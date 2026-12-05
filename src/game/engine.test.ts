import { describe, expect, it } from 'vitest';
import { BOARD, GROUP_SPACES } from './board';
import { applyEventCard, calculateRent, createGame, dispatch, hasMonopoly } from './engine';
import type { GameState } from './types';

const names = ['Ari', 'Bea'];
function move(state: ReturnType<typeof createGame>, dice: [number, number]) { return dispatch(state, { type: 'ROLL', dice }); }

describe('Yuletide City board and engine', () => {
  it('defines exactly 40 spaces with the required mix', () => {
    expect(BOARD).toHaveLength(40);
    expect(BOARD.filter(s => s.kind === 'property')).toHaveLength(22);
    expect(BOARD.filter(s => s.kind === 'transport')).toHaveLength(4);
    expect(BOARD.filter(s => s.kind === 'utility')).toHaveLength(2);
    expect(BOARD.filter(s => s.kind === 'chance')).toHaveLength(3);
    expect(BOARD.filter(s => s.kind === 'community')).toHaveLength(3);
    expect(BOARD.filter(s => s.kind === 'tax')).toHaveLength(2);
  });
  it('creates a 2–6 player table and rejects invalid counts', () => {
    expect(createGame(names).players).toHaveLength(2);
    expect(() => createGame(['Solo'])).toThrow();
    expect(() => createGame(Array(7).fill('Guest'))).toThrow();
  });
  it('moves by two dice, awards salary only on passing start, and permits forced dice for replay', () => {
    const start = createGame(names);
    expect(move(start, [3, 4]).players[0].position).toBe(7);
    const nearStart = { ...start, players: start.players.map((p, i) => i ? p : { ...p, position: 38 }) };
    const crossed = move(nearStart, [1, 2]);
    expect(crossed.players[0].position).toBe(1);
    expect(crossed.players[0].cash).toBe(1700);
  });
  it('purchases property and charges the correct rent', () => {
    let state = move(createGame(names), [1, 1]);
    expect(state.phase).toBe('decision');
    state = dispatch(state, { type: 'BUY', playerId: 'p1', spaceId: 2 });
    expect(state.owners[2]).toBe('p1');
    expect(state.players[0].cash).toBe(1440);
    state = dispatch(state, { type: 'END_TURN', playerId: 'p1' });
    state = move(state, [1, 2]);
    if (state.phase === 'decision') state = dispatch(state, { type: 'PASS', playerId: 'p1', spaceId: state.pendingSpace! });
    state = dispatch(state, { type: 'END_TURN', playerId: 'p1' });
    state = move(state, [1, 1]);
    expect(state.players[1].cash).toBe(1496);
    expect(state.players[0].cash).toBe(1444);
  });
  it('doubles rent for an undeveloped complete color district', () => {
    const start = createGame(names);
    const ids = GROUP_SPACES.evergreen;
    const state = { ...start, owners: Object.fromEntries(ids.map(id => [id, 'p1'])) };
    expect(hasMonopoly(state, state.players[0], 'evergreen')).toBe(true);
    expect(calculateRent(state, ids[0], 7)).toBe(4);
  });
  it('builds evenly and upgrades a fourth house to a hotel', () => {
    const start = createGame(names); const ids = GROUP_SPACES.evergreen;
    const owners = Object.fromEntries(ids.map(id => [id, 'p1']));
    let state: GameState = { ...start, owners, players: start.players.map(p => p.id === 'p1' ? { ...p, properties: ids } : p), phase: 'end' };
    for (let i = 0; i < 8; i++) state = dispatch(state, { type: 'BUILD', playerId: 'p1', spaceId: ids[i % 2] });
    expect(state.hotels[ids[1]]).toBe(true);
    expect(state.houses[ids[1]]).toBe(0);
    expect(calculateRent(state, ids[1], 5)).toBe(154);
    expect(calculateRent({ ...state, hotels: {}, houses: { [ids[0]]: 1 } }, ids[0], 5)).toBe(27);
  });
  it('prevents invalid actions and grants another roll on doubles', () => {
    let state = createGame(names);
    expect(() => dispatch(state, { type: 'BUY', playerId: 'p1', spaceId: 1 })).toThrow();
    state = move(state, [2, 2]);
    state = dispatch(state, { type: 'PASS', playerId: 'p1', spaceId: state.pendingSpace! });
    state = dispatch(state, { type: 'END_TURN', playerId: 'p1' });
    expect(state.activePlayer).toBe(0);
    expect(state.phase).toBe('roll');
  });
  it('sends a third consecutive double to jail', () => {
    let state = createGame(names);
    for (let turn = 0; turn < 3; turn++) {
      state = move(state, [1, 1]);
      if (state.phase === 'decision') state = dispatch(state, { type: 'PASS', playerId: 'p1', spaceId: state.pendingSpace! });
      if (turn < 2) state = dispatch(state, { type: 'END_TURN', playerId: 'p1' });
    }
    expect(state.players[0].jailed).toBe(true);
    expect(state.players[0].position).toBe(10);
  });
  it('handles station house payment and pass', () => {
    const initial = createGame(names); const jailed = { ...initial, players: initial.players.map(p => p.id === 'p1' ? { ...p, jailed: true, getOutCards: 1 } : p) };
    expect(dispatch(jailed, { type: 'PAY_JAIL', playerId: 'p1' }).players[0].cash).toBe(1450);
    expect(dispatch(jailed, { type: 'USE_CARD', playerId: 'p1' }).players[0].jailed).toBe(false);
    const freed = move(jailed, [2, 2]);
    expect(freed.players[0].position).toBe(14);
    expect(freed.players[0].jailed).toBe(false);
  });
  it('applies deterministic snowfall and winter-fund card effects', () => {
    const initial = createGame(names);
    expect(applyEventCard(initial, 'p1', 'chance', 0).players[0].cash).toBe(1600);
    expect(applyEventCard(initial, 'p1', 'community', 4).players[0].getOutCards).toBe(1);
  });
  it('trades assets and cash atomically', () => {
    const initial = createGame(names); const owners = { 1: 'p1', 3: 'p2' };
    const state = { ...initial, owners, players: initial.players.map(p => ({ ...p, properties: p.id === 'p1' ? [1] : [3] })) };
    const traded = dispatch(state, { type: 'TRADE', fromId: 'p1', toId: 'p2', giveProperty: 1, receiveProperty: 3, cash: 100 });
    expect(traded.owners[1]).toBe('p2'); expect(traded.owners[3]).toBe('p1');
    expect(traded.players[0].cash).toBe(1400); expect(traded.players[1].cash).toBe(1600);
  });
  it('marks a player bankrupt when they cannot pay rent and detects the winner', () => {
    const initial = createGame(names); const owners = { 2: 'p2' };
    const state = { ...initial, owners, houses: { 2: 2 }, players: initial.players.map(p => p.id === 'p1' ? { ...p, cash: 20 } : { ...p, properties: [2] }) };
    const result = move(state, [1, 1]);
    expect(result.players[0].bankrupt).toBe(true);
    expect(result.phase).toBe('over');
    expect(result.winner).toBe('p2');
    expect(result.owners[2]).toBe('p2');
    expect(result.players[1].properties).toContain(2);
  });
  it('allows only the active player to roll', () => {
    expect(() => dispatch(createGame(names), { type: 'ROLL', playerId: 'p2' } as never)).toThrow();
  });
});
