-- Private guest rooms. The browser uses only the anon key and anonymous auth.
create table if not exists public.game_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting','started','closed')),
  state jsonb not null default '{"status":"waiting","revision":0}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.room_members (
  room_code text not null references public.game_rooms(code) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  player_id text not null,
  display_name text not null check (char_length(display_name) between 1 and 18),
  joined_at timestamptz not null default now(),
  primary key (room_code, user_id),
  unique (room_code, player_id)
);
create or replace function public.is_room_member(p_code text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from public.room_members where room_code = p_code and user_id = auth.uid());
$$;
alter table public.game_rooms enable row level security;
alter table public.room_members enable row level security;
revoke all on public.game_rooms, public.room_members from anon, authenticated;
grant select on public.game_rooms, public.room_members to authenticated;
drop policy if exists room_member_reads_room on public.game_rooms;
create policy room_member_reads_room on public.game_rooms for select to authenticated using (exists (select 1 from public.room_members m where m.room_code = code and m.user_id = auth.uid()));
drop policy if exists room_member_reads_members on public.room_members;
create policy room_member_reads_members on public.room_members for select to authenticated using (public.is_room_member(room_code));

create or replace function public.create_room(p_name text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_code text; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in as a guest to create a room.'; end if;
  if length(trim(p_name)) not between 1 and 18 then raise exception 'Name must be 1–18 characters.'; end if;
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists(select 1 from public.game_rooms where code = v_code);
  end loop;
  insert into public.game_rooms(code, host_id) values(v_code, v_uid);
  insert into public.room_members(room_code, user_id, player_id, display_name) values(v_code, v_uid, 'p1', trim(p_name));
  return jsonb_build_object('code', v_code, 'status', 'waiting', 'state', jsonb_build_object('status','waiting','revision',0));
end; $$;

create or replace function public.join_room(p_code text, p_name text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_room public.game_rooms%rowtype; v_uid uuid := auth.uid(); v_slot int;
begin
  if v_uid is null then raise exception 'Sign in as a guest to join a room.'; end if;
  if length(trim(p_name)) not between 1 and 18 then raise exception 'Name must be 1–18 characters.'; end if;
  select * into v_room from public.game_rooms where code = upper(p_code) for update;
  if not found or v_room.status <> 'waiting' then raise exception 'Room not found or the game has already started.'; end if;
  if v_room.created_at < now() - interval '24 hours' then update public.game_rooms set status='closed' where code=v_room.code; raise exception 'This room has expired.'; end if;
  if exists(select 1 from public.room_members where room_code = v_room.code and user_id = v_uid) then
    return jsonb_build_object('code', v_room.code, 'state', v_room.state);
  end if;
  select count(*) + 1 into v_slot from public.room_members where room_code = v_room.code;
  if v_slot > 6 then raise exception 'This room is full.'; end if;
  insert into public.room_members(room_code,user_id,player_id,display_name) values(v_room.code,v_uid,'p'||v_slot,trim(p_name));
  return jsonb_build_object('code',v_room.code,'state',v_room.state);
end; $$;

create or replace function public.start_room(p_code text, p_game jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_room public.game_rooms%rowtype; v_count int;
begin
  select * into v_room from public.game_rooms where code = upper(p_code) for update;
  if not found or v_room.host_id <> auth.uid() then raise exception 'Only the room host can start the game.'; end if;
  if v_room.created_at < now() - interval '24 hours' then update public.game_rooms set status='closed' where code=v_room.code; raise exception 'This room has expired.'; end if;
  select count(*) into v_count from public.room_members where room_code = v_room.code;
  if v_count < 2 then raise exception 'At least two players must join first.'; end if;
  if jsonb_typeof(p_game->'players') <> 'array' or jsonb_array_length(p_game->'players') <> v_count then raise exception 'Game player list does not match the room.'; end if;
  update public.game_rooms set status='started', state=jsonb_build_object('status','started','revision',1,'game',p_game), updated_at=now() where code=v_room.code returning * into v_room;
  return v_room.state;
end; $$;

-- A member can only commit for the player slot assigned to their guest session.
-- Revisions make stale writes fail; the game engine validates transitions in the client.
create or replace function public.commit_room_state(p_code text, p_expected_revision int, p_actor text, p_game jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_room public.game_rooms%rowtype; v_member public.room_members%rowtype; v_revision int;
begin
  select * into v_room from public.game_rooms where code=upper(p_code) for update;
  if not found or v_room.status <> 'started' then raise exception 'Game is not active.'; end if;
  if v_room.created_at < now() - interval '24 hours' then update public.game_rooms set status='closed' where code=v_room.code; raise exception 'This room has expired.'; end if;
  select * into v_member from public.room_members where room_code=v_room.code and user_id=auth.uid();
  if not found or v_member.player_id <> p_actor then raise exception 'This session cannot act for that player.'; end if;
  v_revision := coalesce((v_room.state->>'revision')::int, 0);
  if v_revision <> p_expected_revision then raise exception 'Game state changed. Refreshing the latest state.'; end if;
  if jsonb_typeof(p_game->'players') <> 'array' or jsonb_array_length(p_game->'players') > 6 then raise exception 'Invalid game state.'; end if;
  update public.game_rooms set state=jsonb_build_object('status','started','revision',v_revision+1,'game',p_game), updated_at=now() where code=v_room.code returning * into v_room;
  return v_room.state;
end; $$;

create or replace function public.close_room(p_code text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.game_rooms set status='closed', updated_at=now() where code=upper(p_code) and host_id=auth.uid();
  if not found then raise exception 'Only the host can close this room.'; end if;
end; $$;

revoke all on function public.create_room(text), public.join_room(text,text), public.start_room(text,jsonb), public.commit_room_state(text,int,text,jsonb), public.close_room(text) from public;
grant execute on function public.create_room(text), public.join_room(text,text), public.start_room(text,jsonb), public.commit_room_state(text,int,text,jsonb), public.close_room(text) to authenticated;
alter publication supabase_realtime add table public.game_rooms;
alter publication supabase_realtime add table public.room_members;
