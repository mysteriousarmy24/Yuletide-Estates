import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowLeft, ArrowRight, AudioLines, BookOpen, Check, CircleHelp, Dices, DoorOpen, Gift, History, House, Landmark, LockKeyhole, Plus, Settings, ShieldCheck, Snowflake, Sparkles, Sprout, Volume2, VolumeX, Wifi, X } from 'lucide-react';
import { BOARD, GROUP_COLORS } from '../game/board';
import { createGame, currentPlayer } from '../game/engine';
import { formatExactEur, formatMoney } from '../game/money';
import { useGame } from '../game/store';
import type { GameAction, Player, SpaceKind } from '../game/types';
import { supabase, supabaseReady } from '../online/supabase';

type Screen = 'welcome' | 'setup' | 'join' | 'lobby' | 'game';
function playCue(kind: 'roll' | 'buy' | 'build' | 'event' | 'turn') {
  try {
    const audio = new AudioContext();
    const notes: Record<typeof kind, number[]> = { roll: [440, 660], buy: [523, 659, 784], build: [392, 523, 659], event: [784, 659, 523], turn: [392, 523] };
    notes[kind].forEach((frequency, index) => {
      const start = audio.currentTime + index * .095;
      const oscillator = audio.createOscillator(); const gain = audio.createGain();
      oscillator.type = kind === 'roll' ? 'triangle' : 'sine'; oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(.0001, start); gain.gain.exponentialRampToValueAtTime(.035, start + .018); gain.gain.exponentialRampToValueAtTime(.0001, start + .17);
      oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(start); oscillator.stop(start + .18);
    });
    window.setTimeout(() => void audio.close(), 650);
  } catch { /* Audio is optional on restricted devices. */ }
}
const avatars = ['✦', '❄', '♟', '✺', '☼', '❋'];
const diceGlyph = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
function App() {
  const game = useGame(s => s.game); const act = useGame(s => s.act); const start = useGame(s => s.start); const sound = useGame(s => s.sound); const toggleSound = useGame(s => s.toggleSound); const error = useGame(s => s.error);
  const [screen, setScreen] = useState<Screen>('welcome'); const [names, setNames] = useState(['', '']); const [mode, setMode] = useState<'local' | 'online'>('local'); const [roomCode, setRoomCode] = useState(''); const [roomStatus, setRoomStatus] = useState(''); const [roomPeople, setRoomPeople] = useState<{ player_id: string; display_name: string }[]>([]); const [roomHost, setRoomHost] = useState(false); const [onlineRevision, setOnlineRevision] = useState(0); const [modal, setModal] = useState<'history' | 'rules' | 'settings' | 'trade' | 'property' | null>(null); const [eventNotice, setEventNotice] = useState(''); const [selected, setSelected] = useState<number | null>(null); const [tab, setTab] = useState<'players' | 'activity'>('players'); const [loading, setLoading] = useState(false);
  const players = useMemo(() => game?.players.filter(p => !p.bankrupt) ?? [], [game]);
  useEffect(() => {
    if (!supabase || !roomCode || !['lobby', 'game'].includes(screen)) return;
    const client = supabase;
    const refreshMembers = async () => {
      const { data } = await client.from('room_members').select('player_id,display_name').eq('room_code', roomCode).order('joined_at');
      if (data) setRoomPeople(data);
    };
    const refreshRoom = async () => {
      const { data } = await client.from('game_rooms').select('state,status').eq('code', roomCode).maybeSingle();
      const state = data?.state as { status?: string; revision?: number; game?: unknown } | undefined;
      if (state?.revision) setOnlineRevision(state.revision);
      if (state?.status === 'started' && state.game) { useGame.getState().setGame(state.game as never); setScreen('game'); }
      if (data?.status === 'closed') setRoomStatus('The host closed this room.');
    };
    void refreshMembers(); void refreshRoom();
    const channel = client.channel(`room-watch-${roomCode}`).on('postgres_changes', { event: '*', schema: 'public', table: 'game_rooms', filter: `code=eq.${roomCode}` }, () => { void refreshRoom(); }).on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `room_code=eq.${roomCode}` }, () => { void refreshMembers(); }).subscribe(status => { if (status === 'SUBSCRIBED') { setRoomStatus('Connected · live sync'); void refreshRoom(); void refreshMembers(); } else setRoomStatus(status === 'CHANNEL_ERROR' ? 'Reconnecting to the room…' : 'Connecting to room…'); });
    return () => { void client.removeChannel(channel); };
  }, [roomCode, screen]);
  const addName = () => names.length < 6 && setNames([...names, '']);
  const setName = (i: number, value: string) => setNames(names.map((n, j) => i === j ? value : n));
  const startLocal = () => { start(names.map((n, i) => n.trim() || `Player ${i + 1}`)); setScreen('game'); };
  async function onlineStart(create: boolean) {
    setLoading(true); setRoomStatus('');
    try {
      if (!supabaseReady || !supabase) throw new Error('Add your Supabase URL and anon key to .env.local to use online rooms. Local play is ready now.');
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) { const { error: authError } = await supabase.auth.signInAnonymously(); if (authError) throw authError; }
      if (create) {
        const { data, error: createError } = await supabase.rpc('create_room', { p_name: names[0]?.trim() || 'Host' }); if (createError) throw createError;
        const record = data as { code: string }; setRoomCode(record.code); setRoomHost(true); setMode('online'); setScreen('lobby'); setRoomStatus(`Room ${record.code} created. Share the code with friends.`);
      } else {
        const { data, error: joinError } = await supabase.rpc('join_room', { p_code: roomCode.toUpperCase(), p_name: names[0]?.trim() || 'Guest' }); if (joinError) throw joinError;
        const row = data as { code: string }; setRoomCode(row.code); setRoomHost(false); setMode('online'); setScreen('lobby');
      }
    } catch (e) { setRoomStatus(e instanceof Error ? e.message : 'Could not connect to the room.'); }
    finally { setLoading(false); }
  }
  async function beginOnlineGame() {
    if (!supabase || !roomCode) return;
    try {
      const gameState = createGame(roomPeople.map(p => p.display_name));
      const { error: updateError } = await supabase.rpc('start_room', { p_code: roomCode, p_game: gameState }); if (updateError) throw updateError;
      useGame.getState().setGame(gameState); setOnlineRevision(1); setScreen('game');
    } catch (e) { setRoomStatus(e instanceof Error ? e.message : 'Could not start.'); }
  }
  async function leaveLobby() {
    if (roomHost && supabase && roomCode) await supabase.rpc('close_room', { p_code: roomCode });
    setScreen('welcome'); setRoomCode(''); setRoomPeople([]); setRoomStatus('');
  }
  async function leaveTable() {
    if (mode === 'online' && roomHost && supabase && roomCode) await supabase.rpc('close_room', { p_code: roomCode });
    useGame.getState().setGame(null); setScreen('welcome'); setRoomCode(''); setRoomPeople([]); setRoomStatus('');
  }
  const doAct = (action: GameAction) => {
    const before = useGame.getState().game;
    act(action);
    const after = useGame.getState().game;
    const eventEntry = after?.log.find(entry => entry.type === 'event' && !before?.log.some(previous => previous.id === entry.id));
    if (eventEntry) setEventNotice(eventEntry.text);
    if (sound && before !== after && !useGame.getState().error) playCue(eventEntry ? 'event' : action.type === 'ROLL' ? 'roll' : action.type === 'BUY' ? 'buy' : action.type === 'BUILD' ? 'build' : action.type === 'END_TURN' ? 'turn' : 'roll');
    if (mode === 'online' && supabase && roomCode && before && after && before !== after && !useGame.getState().error) {
      const actorId = before.players[before.activePlayer].id;
      void supabase.rpc('commit_room_state', { p_code: roomCode, p_expected_revision: onlineRevision, p_actor: actorId, p_game: after }).then(async ({ error: commitError }) => {
        if (commitError) {
          setRoomStatus(commitError.message);
          const { data } = await supabase!.from('game_rooms').select('state').eq('code', roomCode).maybeSingle();
          const row = data?.state as { revision?: number; game?: unknown } | undefined;
          if (row?.game) useGame.getState().setGame(row.game as never);
          if (row?.revision) setOnlineRevision(row.revision);
        } else setOnlineRevision(v => v + 1);
      });
    }
  };

  if (screen === 'welcome') return <main className="welcome"><div className="winter-halo"/><nav className="topbar"><div className="brand"><div className="brand-mark"><Snowflake size={18}/></div><span>YUletide <b>ESTATES</b></span></div><div className="topbar-right"><span className="season"><span className="live-dot"/> WINTER SEASON · 2026</span><button className="icon-button" aria-label="Settings" onClick={() => setModal('settings')}><Settings size={17}/></button></div></nav><section className="hero"><div className="eyebrow"><span/> A CITY BUILT FOR THE SEASON <span/></div><h1>Make a little<br/><em>winter magic.</em></h1><p className="hero-copy">A cozy city. A clever deal. A holiday tradition<br className="desktop-only"/> waiting to begin.</p><div className="hero-actions"><button className="button button-gold" onClick={() => { setMode('local'); setScreen('setup'); }}>Start a new game <ArrowRight size={16}/></button><button className="button button-ghost" onClick={() => { setMode('online'); setScreen('join'); }}>Join a room <ArrowRight size={16}/></button></div><div className="hero-foot"><div className="players-pips">{avatars.slice(0, 4).map((a, i) => <span key={a} style={{ zIndex: 5 - i }}>{a}</span>)}</div><div><b>2–6 players</b><small>Pass the cocoa. Pass go.</small></div><span className="hero-separator"/><div className="secure"><ShieldCheck size={14}/> NO ACCOUNT NEEDED</div></div></section><div className="hero-art" aria-hidden="true"><div className="moon-disc"/><div className="star star-a">✳</div><div className="star star-b">✦</div><div className="star star-c">✧</div><div className="cityline">{Array.from({ length: 15 }, (_, i) => <div key={i} className={`house house-${i % 5}`} style={{ height: `${102 + ((i * 61) % 140)}px` }}><div className="roof"/><div className="windows">{Array.from({ length: 6 }, (_, j) => <i key={j} className={(i + j) % 3 === 0 ? 'lit' : ''}/>)}</div><span className="building-label">{['NORTH','FIR','NOEL','AURORA','YULE'][i % 5]}</span></div>)}</div><div className="snow-layer">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * -1.7}s`, animationDuration: `${7 + (i % 7)}s` }}/>)}</div><div className="art-caption"><span>01 / A NEW HOLIDAY TRADITION</span><span>EST. IN YULETIDE CITY</span></div></div><footer className="welcome-footer"><span>© YULETIDE CITY, EST. 1894</span><span>MADE FOR THE MOST WONDERFUL TIME OF THE YEAR <Sparkles size={12}/></span><button onClick={() => setModal('rules')}>HOW TO PLAY <ArrowRight size={12}/></button></footer><Modal kind={modal} close={() => setModal(null)}/></main>;

  if (screen === 'setup') return <main className="subpage"><TopNav back={() => setScreen('welcome')} title="A new table"/><div className="setup-card"><div className="eyebrow">{mode === 'local' ? 'LOCAL GAME' : 'ONLINE ROOM'}</div><h1>Who’s joining<br/><em>the festivities?</em></h1><p className="muted">Choose a name for every player. You can invite up to six.</p><div className="name-list">{names.map((name, i) => <label className="name-field" key={i}><span className="player-number" style={{ color: ['#c95f58','#5d8ec1','#dfa94e','#69a47d','#a776ba','#52a8a1'][i] }}>{avatars[i]}</span><input value={name} maxLength={18} onChange={e => setName(i, e.target.value)} placeholder={`Player ${i + 1}`} aria-label={`Player ${i + 1} name`}/>{i === 0 && <span className="host-chip">HOST</span>}</label>)}</div>{names.length < 6 && <button className="add-player" onClick={addName}><Plus size={15}/> Add another player</button>}{error && <p className="error-text">{error}</p>}<button className="button button-gold full-button" onClick={startLocal}>Set up the board <ArrowRight size={16}/></button><button className="text-link" onClick={() => setScreen('welcome')}><ArrowLeft size={14}/> Back to the welcome screen</button></div><div className="setup-note"><LockKeyhole size={14}/> Names stay on this device for local games.</div></main>;

  if (screen === 'join') return <main className="subpage"><TopNav back={() => setScreen('welcome')} title="Play together"/><div className="setup-card join-card"><div className="eyebrow">PRIVATE ONLINE ROOM</div><h1>Meet in the<br/><em>town square.</em></h1><p className="muted">Enter the six-character room code from your host.</p><label className="room-code-field"><input maxLength={6} value={roomCode} onChange={e => setRoomCode(e.target.value.toUpperCase())} placeholder="A B C 1 2 3" aria-label="Room code"/><LockKeyhole size={17}/></label><label className="name-field"><span className="player-number">✦</span><input value={names[0]} onChange={e => setNames([e.target.value, ...names.slice(1)])} placeholder="Your name" aria-label="Your name"/></label><button className="button button-gold full-button" disabled={loading || roomCode.length !== 6} onClick={() => onlineStart(false)}>{loading ? 'Connecting…' : 'Join the room'} <ArrowRight size={16}/></button><div className="divider"><span/> OR <span/></div><label className="name-field"><span className="player-number">✦</span><input value={names[0]} onChange={e => setNames([e.target.value, ...names.slice(1)])} placeholder="Host name" aria-label="Host name"/></label><button className="button button-ghost full-button" disabled={loading} onClick={() => onlineStart(true)}><Plus size={15}/> Create a room</button>{roomStatus && <p className="error-text">{roomStatus}</p>}<p className="tiny-note"><Wifi size={13}/> Online play needs a Supabase project. Local play works offline.</p></div></main>;

  if (screen === 'lobby') return <main className="subpage"><TopNav back={leaveLobby} title="Leave room"/><div className="setup-card lobby-card"><div className="eyebrow"><i className="live-dot"/> PRIVATE GAME LOBBY</div><h1>Gather round<br/><em>the tree.</em></h1><p className="muted">Share this code with your friends so they can find your table.</p><div className="lobby-code" onClick={() => void navigator.clipboard?.writeText(roomCode)}><span>{roomCode.split('').join(' ')}</span><button aria-label="Copy room code"><Check size={15}/></button></div><div className="lobby-players"><div className="lobby-label">AT THE TABLE <span>{roomPeople.length} / 6</span></div>{roomPeople.map((p, i) => <div className="lobby-person" key={p.player_id}><span style={{ background: ['#c95f58','#5d8ec1','#dfa94e','#69a47d','#a776ba','#52a8a1'][i] }}>{avatars[i]}</span><b>{p.display_name}</b>{i === 0 && <i>HOST</i>}<Check size={14}/></div>)}{roomPeople.length < 2 && <div className="lobby-wait"><span className="live-dot"/> Waiting for another player to join…</div>}</div>{roomHost && <button className="button button-gold full-button" disabled={roomPeople.length < 2} onClick={beginOnlineGame}>Start the game <ArrowRight size={16}/></button>}{!roomHost && <p className="status-text">Waiting for the host to start the game.</p>}<p className="tiny-note"><Wifi size={13}/> {roomStatus || 'Connecting to room…'}</p></div></main>;

  if (!game) return null;
  const current = currentPlayer(game); const selectedSpace = selected === null ? undefined : BOARD[selected];
  return <main className="game-shell"><header className="game-header"><div className="brand compact"><div className="brand-mark"><Snowflake size={16}/></div><span>YUletide <b>ESTATES</b></span></div><div className="room-pill"><span className="live-dot"/> {mode === 'online' ? `ROOM ${roomCode || '—'}` : 'LOCAL GAME'} <span>·</span> {mode === 'online' ? (roomStatus.startsWith('Connected') ? 'CONNECTED' : 'RECONNECTING') : `TURN ${game.turn}`}</div><div className="head-tools"><button className="icon-button" aria-label="Game rules" onClick={() => setModal('rules')}><CircleHelp size={17}/></button><button className="icon-button" aria-label="Transaction history" onClick={() => setModal('history')}><History size={17}/></button><button className="icon-button" aria-label={sound ? 'Mute sound' : 'Enable sound'} onClick={toggleSound}>{sound ? <Volume2 size={17}/> : <VolumeX size={17}/>}</button><button className="exit-button" onClick={leaveTable}><DoorOpen size={15}/> <span>Leave table</span></button></div></header>
    <div className="game-content">
      <section className="board-wrap">
        <Board game={game} onSelect={id => { setSelected(id); setModal('property'); }} />
        <div className="board-mobile-hint"><ArrowLeft size={13}/> Swipe to explore the board <ArrowRight size={13}/></div>
      </section>
      <aside className="game-sidebar">
        <div className="turn-card">
          <div className="turn-card-top">
            <span className="eyebrow"><i className="live-dot"/> {game.phase === 'over' ? 'GAME COMPLETE' : `${current.name.toUpperCase()}’S TURN`}</span>
            <span className="turn-count">#{game.turn}</span>
          </div>
          {game.phase === 'over' ? <>
            <h2>Lovely game,<br/><em>{game.players.find(p => p.id === game.winner)?.name}.</em></h2>
            <p className="muted">The city has a new winter legend.</p>
            <button className="button button-gold full-button" onClick={() => { useGame.getState().setGame(null); setScreen('setup'); }}>Play again <ArrowRight size={15}/></button>
          </> : <>
            <div className="turn-heading">
              <span className="turn-avatar" style={{ background: current.color }}>{avatars[game.activePlayer]}</span>
              <div><h2>{current.name}<span className="turn-is"> is up</span></h2><small>{current.jailed ? 'At the station house' : game.phase === 'decision' ? `Landed on ${BOARD[game.pendingSpace ?? 0].name}` : game.phase === 'roll' ? 'Ready to roll the dice' : 'Make your move'}</small></div>
            </div>
            <div className="position-readout"><span className="position-pulse" style={{ background: current.color }}/><span>YOU ARE AT <b>{BOARD[current.position].name}</b></span><span className="position-index">{String(current.position + 1).padStart(2, '0')} / 40</span></div><div className="turn-cash"><span>AVAILABLE BALANCE · EUR</span><b>{formatMoney(current.cash)}</b></div>
            {current.jailed ? (game.phase === 'roll' ? <div className="action-stack">
              <button className="button button-gold full-button" onClick={() => doAct({ type: 'ROLL' })}><Dices size={17}/> Try for doubles</button>
              <div className="split-buttons"><button className="button button-subtle" disabled={current.cash < 50_000} onClick={() => doAct({ type: 'PAY_JAIL', playerId: current.id })}>Pay €50k</button><button className="button button-subtle" disabled={!current.getOutCards} onClick={() => doAct({ type: 'USE_CARD', playerId: current.id })}>Use a pass</button></div>
            </div> : <button className="button button-gold full-button" onClick={() => doAct({ type: 'END_TURN', playerId: current.id })}>End turn <ArrowRight size={16}/></button>) : game.phase === 'roll' ? <button className="button button-gold roll-button" onClick={() => doAct({ type: 'ROLL' })}><Dices size={19}/> Roll the dice <span className="key-tip">2 × D6</span></button> : game.phase === 'decision' ? <div className="action-stack">
              <button className="button button-gold full-button" disabled={current.cash < (BOARD[game.pendingSpace ?? 0].price ?? 0)} onClick={() => doAct({ type: 'BUY', playerId: current.id, spaceId: game.pendingSpace! })}><Landmark size={16}/> Buy for {BOARD[game.pendingSpace ?? 0].price}</button>
              <button className="button button-subtle full-button" onClick={() => doAct({ type: 'PASS', playerId: current.id, spaceId: game.pendingSpace! })}>Let it go</button>
            </div> : <>
              <div className="build-list">{current.properties.filter(id => {
                const space = BOARD[id];
                if (!space.group || game.hotels[id] || (game.houses[id] ?? 0) >= 4 || current.cash < (space.buildCost ?? 0)) return false;
                const group = game.spaces.filter(other => other.group === space.group);
                return group.every(other => game.owners[other.id] === current.id) && (game.houses[id] ?? 0) + 1 <= Math.min(...group.map(other => (game.houses[other.id] ?? 0) + (game.hotels[other.id] ? 5 : 0))) + 1;
              }).map(id => <button className="build-button" key={id} onClick={() => doAct({ type: 'BUILD', playerId: current.id, spaceId: id })}><House size={13}/> Improve {BOARD[id].name}<span>{BOARD[id].buildCost}</span></button>)}</div>
              <button className="button button-gold full-button" onClick={() => doAct({ type: 'END_TURN', playerId: current.id })}>{game.lastRoll?.doubles && game.doublesCount ? 'Roll again' : 'End turn'} <ArrowRight size={16}/></button>
            </>}
            {game.lastRoll && <div className="dice-result"><div className="die">{diceGlyph[game.lastRoll.dice[0] - 1]}</div><div className="die">{diceGlyph[game.lastRoll.dice[1] - 1]}</div><span>= {game.lastRoll.total}</span>{game.lastRoll.doubles && <b>DOUBLES!</b>}</div>}
            {error && <p className="error-text inline-error">{error}</p>}
          </>}
        </div>
      <div className="side-section"><div className="side-tabs"><button className={tab === 'players' ? 'active' : ''} onClick={() => setTab('players')}>PLAYERS <span>{players.length}</span></button><button className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')}>ACTIVITY</button></div>{tab === 'players' ? <div className="player-list">{players.map(p => <PlayerRow key={p.id} player={p} active={p.id === current.id} selected={selected} onSelect={id => { setSelected(id); setModal('property'); }}/>)}</div> : <div className="activity-list">{game.log.slice(0, 5).map(entry => <div className="activity-entry" key={entry.id}><i className={`activity-dot ${entry.type}`}/><span>{entry.text}</span></div>)}</div>}</div><div className="side-bottom"><button onClick={() => setModal('trade')}><ArrowRight size={14}/> Make a trade</button><button onClick={() => setModal('rules')}><BookOpen size={14}/> City guide</button><button onClick={() => setModal('history')}><History size={14}/> Full history</button></div></aside></div><footer className="game-footer"><span><span className="live-dot"/> YULETIDE CITY · POP. 12,408</span><span>TAKE YOUR TIME. THE SNOW ISN’T GOING ANYWHERE.</span><button onClick={() => setModal('settings')}><Settings size={13}/> GAME SETTINGS</button></footer>
    <Modal kind={modal} close={() => setModal(null)} game={game} selected={selectedSpace} act={doAct}/>{eventNotice && <EventCard text={eventNotice} close={() => setEventNotice('')}/>}</main>;
}

function TopNav({ back, title }: { back: () => void; title: string }) { return <nav className="topbar subnav"><button className="back-link" onClick={back}><ArrowLeft size={16}/> <span>{title}</span></button><div className="brand"><div className="brand-mark"><Snowflake size={18}/></div><span>YUletide <b>ESTATES</b></span></div></nav>; }

function Board({ game, onSelect }: { game: NonNullable<ReturnType<typeof useGame.getState>['game']>; onSelect: (id: number) => void }) {
  const coord = (id: number): [number, number] => {
    if (id <= 10) return [11, 11 - id];
    if (id <= 20) return [11 - (id - 10), 1];
    if (id <= 30) return [1, id - 19];
    return [id - 29, 11];
  };
  return <div className="board-frame"><div className="board" role="grid" aria-label="World cities game board">{BOARD.map(space => { const [row, col] = coord(space.id); const owner = game.players.find(p => p.id === game.owners[space.id]); const pieces = game.players.filter(p => p.position === space.id && !p.bankrupt); const property = ['property','transport','utility'].includes(space.kind); return <button role="gridcell" aria-label={`${space.name}${owner ? ` owned by ${owner.name}` : ''}`} key={space.id} onClick={() => onSelect(space.id)} className={`board-space kind-${space.kind} ${space.id % 10 === 0 ? 'corner' : ''}`} style={{ gridRow: row, gridColumn: col, '--group-color': space.group ? GROUP_COLORS[space.group] : '#bda96f' } as CSSProperties}><span className="space-number">{String(space.id + 1).padStart(2, '0')}</span>{property && space.kind === 'property' && <span className="property-band"/>}{space.flag && <span className="space-flag" aria-hidden="true">{space.flag}</span>}<SpaceGlyph kind={space.kind}/><span className="space-name">{space.name}</span>{space.price && <span className="space-price">{formatMoney(space.price)}</span>}{owner && <span className="owner-strip" style={{ background: owner.color }} />}{(game.houses[space.id] ?? 0) > 0 && <span className="build-marker">{Array.from({ length: game.houses[space.id] ?? 0 }, (_, i) => <i key={i}/> )}</span>}{game.hotels[space.id] && <span className="hotel-marker">◆</span>}<span className="tokens">{pieces.map(p => <i key={p.id} title={p.name} style={{ background: p.color }}>{avatars[game.players.indexOf(p)]}</i>)}</span></button>; })}<div className="board-center" style={{ gridRow: '2 / 11', gridColumn: '2 / 11' }}><div className="center-ornament">✳</div><span className="center-kicker">A GLOBAL PROPERTY TOUR</span><h2>World<br/><em>Cities</em></h2><div className="center-divider"><span/>✦<span/></div><p>22 PRIME CITY ADDRESSES</p><div className="center-icons"><span>🌍</span><span>✦</span><span>🏙️</span></div><small>Buy. Build. Explore.</small></div></div><div className="board-caption"><span><Snowflake size={13}/> WORLD CITIES EDITION · € EUR</span><span>100 M² PRIME HOME BENCHMARKS</span></div></div>;
}
function SpaceGlyph({ kind }: { kind: SpaceKind }) { const map: Record<SpaceKind, ReactNode> = { start: <Sprout/>, property: <House/>, transport: <ArrowRight/>, utility: <AudioLines/>, chance: <Sparkles/>, community: <Gift/>, tax: <Landmark/>, jail: <LockKeyhole/>, free: <Sparkles/>, 'go-to-jail': <DoorOpen/> }; return <span className="space-glyph">{map[kind]}</span>; }
function PlayerRow({ player, active, selected, onSelect }: { player: Player; active: boolean; selected: number | null; onSelect: (id: number) => void }) { return <div className={`player-row ${active ? 'current' : ''}`}><span className="player-dot" style={{ background: player.color }}>{avatars[Number(player.id.slice(-1)) - 1] || '✦'}</span><div className="player-data"><b>{player.name}{active && <i>UP</i>}</b><small>{player.properties.length} {player.properties.length === 1 ? 'place' : 'places'}</small></div><strong>{formatMoney(player.cash)}</strong><div className="player-assets">{player.properties.slice(0, 4).map(id => <button title={BOARD[id].name} key={id} style={{ background: BOARD[id].group ? GROUP_COLORS[BOARD[id].group!] : '#bda96f' }} onClick={() => onSelect(id)}/>)}</div>{selected !== null && player.properties.includes(selected) && <Check size={12} className="owned-check"/>}</div>; }

function Modal({ kind, close, game, selected, act }: { kind: 'history' | 'rules' | 'settings' | 'trade' | 'property' | null; close: () => void; game?: NonNullable<ReturnType<typeof useGame.getState>['game']>; selected?: typeof BOARD[number]; act?: (action: GameAction) => void }) {
  const player = game ? currentPlayer(game) : null; const [targetId, setTargetId] = useState(''); const [tradeSpace, setTradeSpace] = useState(-1); const [tradeCash, setTradeCash] = useState(0);
  if (!kind) return null;
  const title = kind === 'history' ? 'A little history' : kind === 'rules' ? 'The city guide' : kind === 'settings' ? 'Make yourself at home' : kind === 'trade' ? 'A friendly exchange' : selected?.name ?? 'Details';
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}><section className="modal-card"><button className="modal-close" aria-label="Close" onClick={close}><X size={18}/></button><div className="eyebrow">{kind === 'property' ? 'CITY DIRECTORY' : 'YUletide ESTATES'}</div><h2>{selected?.flag && kind === 'property' ? `${selected.flag} ${title}` : title}</h2>{kind === 'history' && <div className="modal-log">{game?.log.map(entry => <div key={entry.id}><i className={`activity-dot ${entry.type}`}/><span>{entry.text}</span>{entry.amount !== undefined && <b>{entry.type === 'income' ? '+' : '−'}{entry.amount}</b>}</div>)}</div>}{kind === 'property' && selected && <div className="property-detail"><span className="detail-glyph"><SpaceGlyph kind={selected.kind}/></span>{selected.group && <div className="group-chip" style={{ background: GROUP_COLORS[selected.group] }}/>}<p>{selected.description || (selected.kind === 'property' ? 'A charming address in the winter city.' : selected.kind === 'transport' ? 'A dependable ride across town.' : selected.kind === 'utility' ? 'Keeps the whole city glowing.' : 'A familiar place in Yuletide City.')}</p>{selected.kind === 'property' && <div className="benchmark-note">{selected.country} · {selected.benchmarkAreaM2} m² prime home · {formatExactEur(selected.valuePerSqmEur ?? 0)}/m²<small>Reference: Savills World Cities Prime Residential Index, H1 2025. Rounded game benchmark.</small></div>}{selected.price && <div className="detail-stats"><span>ACQUISITION <b>{formatMoney(selected.price)}</b></span><span>MONTHLY RENT <b>{formatMoney(selected.rent || 0)}</b></span>{selected.buildCost && <span>IMPROVEMENT <b>{formatMoney(selected.buildCost)}</b></span>}</div>}{game?.owners[selected.id] && <p className="owner-note">Owned by {game.players.find(p => p.id === game.owners[selected.id])?.name}</p>}</div>}{kind === 'rules' && <div className="rules-copy"><p>Tour 22 famous cities and collect <b>€200k</b> when you pass World Square. City prices are rounded 100 m² prime-home benchmarks using Savills H1 2025 €/m² data; monthly rent applies a 3.2% annual yield assumption. Values represent prime homes, not typical city-wide prices.</p><p><b>Your turn:</b> Roll two dice, follow the space prompt, then end your turn. Doubles grant another roll; three doubles in a row send you to the station house.</p><p><b>Build:</b> Own every address in a color district to build. Add homes evenly across the district; a fourth home can become a hotel.</p><p><b>Station house:</b> Roll doubles, pay €50k, or use a pass. After three failed rolls, pay €50k and move by your roll.</p><p><b>Game over:</b> If you cannot pay a debt, you are bankrupt. Last player still in the city wins.</p></div>}{kind === 'trade' && game && player && <div className="trade-form"><p>Swap one of your addresses for a neighbor’s property, with an optional cash offer.</p><label>Trade partner<select value={targetId} onChange={e => setTargetId(e.target.value)}><option value="">Choose a player</option>{game.players.filter(p => p.id !== player.id && !p.bankrupt).map(p => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>You offer<select value={tradeSpace} onChange={e => setTradeSpace(Number(e.target.value))}><option value={-1}>Choose an address</option>{player.properties.map(id => <option key={id} value={id}>{BOARD[id].name}</option>)}</select></label><label>They offer<select id="receive-property"><option value={-1}>No property</option>{game.players.find(p => p.id === targetId)?.properties.map(id => <option key={id} value={id}>{BOARD[id].name}</option>)}</select></label><label>Cash from you<input type="number" min="0" max={player.cash} value={tradeCash} onChange={e => setTradeCash(Number(e.target.value))}/></label><button className="button button-gold full-button" disabled={!targetId || tradeSpace < 0} onClick={() => { const receive = Number((document.getElementById('receive-property') as HTMLSelectElement)?.value ?? -1); act?.({ type: 'TRADE', fromId: player.id, toId: targetId, giveProperty: tradeSpace, receiveProperty: receive, cash: tradeCash }); close(); }}>Complete this trade <ArrowRight size={15}/></button></div>}{kind === 'settings' && <div className="rules-copy"><p>Sounds are {useGame.getState().sound ? 'on' : 'muted'} for this device. Use the speaker button at the table to change this.</p><p>This game is designed for a shared screen. For private online rooms, configure Supabase in the project environment.</p><p>House rules: there is no auction when a property is passed; players may trade at any time.</p></div>}<button className="button button-subtle full-button modal-done" onClick={close}>Back to the city <Check size={15}/></button></section></div>;
}

function EventCard({ text, close }: { text: string; close: () => void }) { return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}><section className="event-modal"><span className="event-sigil"><Sparkles size={24}/></span><div className="eyebrow">A MESSAGE FROM THE CITY</div><h2>Winter has a way<br/><em>of surprising us.</em></h2><p>{text}</p><button className="button button-gold full-button" onClick={close}>On we go <ArrowRight size={15}/></button></section></div>; }

export default App;
