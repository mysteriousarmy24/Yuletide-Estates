import { BOARD, GROUP_SPACES } from './board';
import type { GameAction, GameState, HistoryEntry, Player, PropertyGroup } from './types';

export const GAME_ECONOMY = { currency: 'EUR', startingCash: 4_000_000, salary: 200_000, jailFine: 50_000 } as const;
const salary = GAME_ECONOMY.salary;
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
function note(state: GameState, text: string, type: HistoryEntry['type'] = 'system', amount?: number): GameState {
  return { ...state, log: [{ id: uid(), text, type, amount }, ...state.log].slice(0, 80) };
}
function active(state: GameState, id: string) { return state.players[state.activePlayer]?.id === id && !state.players[state.activePlayer]?.bankrupt; }
function replacePlayer(state: GameState, player: Player): GameState { return { ...state, players: state.players.map(p => p.id === player.id ? player : p) }; }
function ownsGroup(state: GameState, player: Player, group: PropertyGroup) { return GROUP_SPACES[group].every(id => state.owners[id] === player.id); }

export function createGame(names: string[]): GameState {
  if (names.length < 2 || names.length > 6) throw new Error('A game needs 2–6 players.');
  const colors = ['#c95f58', '#5d8ec1', '#dfa94e', '#69a47d', '#a776ba', '#52a8a1'];
  const players = names.map((name, i) => ({ id: `p${i + 1}`, name: name.trim() || `Player ${i + 1}`, color: colors[i], cash: GAME_ECONOMY.startingCash, position: 0, properties: [], jailed: false, jailTurns: 0, getOutCards: 0, bankrupt: false }));
  return { players, activePlayer: 0, spaces: BOARD, owners: {}, houses: {}, hotels: {}, phase: 'roll', doublesCount: 0, log: [{ id: uid(), text: 'The gates of Yuletide City are open. Let the festivities begin!', type: 'system' }], turn: 1 };
}

function bankrupt(state: GameState, debtor: Player, creditor?: Player): GameState {
  let next = replacePlayer(state, { ...debtor, bankrupt: true, cash: 0, properties: [] });
  const owners = { ...state.owners };
  const houses = { ...state.houses };
  const hotels = { ...state.hotels };
  const assets = Object.entries(state.owners).filter(([, owner]) => owner === debtor.id).map(([id]) => Number(id));
  for (const id of assets) {
    if (creditor) owners[id] = creditor.id;
    else delete owners[id];
    delete houses[id]; delete hotels[id];
  }
  if (creditor) {
    const target = next.players.find(p => p.id === creditor.id)!;
    next = replacePlayer(next, { ...target, properties: [...new Set([...target.properties, ...assets])] });
  }
  next = { ...next, owners, houses, hotels };
  const remaining = next.players.filter(p => !p.bankrupt);
  if (remaining.length === 1) next = { ...next, phase: 'over', winner: remaining[0].id };
  return note(next, `${debtor.name} is out of the game.`, 'system');
}
function charge(state: GameState, payer: Player, amount: number, recipient?: Player): GameState {
  if (amount <= 0) return state;
  if (payer.cash < amount) return bankrupt(state, payer, recipient);
  let next = replacePlayer(state, { ...payer, cash: payer.cash - amount });
  if (recipient) {
    const target = next.players.find(p => p.id === recipient.id)!;
    next = replacePlayer(next, { ...target, cash: target.cash + amount });
  }
  return next;
}
function rentFor(state: GameState, spaceId: number, diceTotal: number): number {
  const space = BOARD[spaceId];
  const ownerId = state.owners[spaceId];
  const owner = state.players.find(p => p.id === ownerId);
  if (!owner || owner.bankrupt) return 0;
  if (space.kind === 'property' && space.group) {
    const numOwned = GROUP_SPACES[space.group].filter(id => state.owners[id] === ownerId).length;
    const base = space.rent ?? 0;
    if (state.hotels[spaceId]) return base + (space.buildCost ?? 0) * 3;
    const houses = state.houses[spaceId] ?? 0;
    const developedDistrict = GROUP_SPACES[space.group].some(id => (state.houses[id] ?? 0) > 0 || state.hotels[id]);
    const undevelopedMonopoly = numOwned === GROUP_SPACES[space.group].length && !developedDistrict;
    return (base + houses * Math.ceil((space.buildCost ?? 0) / 2)) * (undevelopedMonopoly ? 2 : 1);
  }
  if (space.kind === 'transport') {
    const n = Object.entries(state.owners).filter(([id, o]) => o === ownerId && BOARD[Number(id)].kind === 'transport').length;
    return [32_000, 64_000, 128_000, 256_000][Math.min(n, 4) - 1] ?? 32_000;
  }
  if (space.kind === 'utility') {
    const n = Object.entries(state.owners).filter(([id, o]) => o === ownerId && BOARD[Number(id)].kind === 'utility').length;
    return diceTotal * (n === 2 ? 20_000 : 8_000);
  }
  return 0;
}
function land(state: GameState, playerId: string, diceTotal: number): GameState {
  if (state.phase === 'over') return state;
  const player = state.players.find(p => p.id === playerId)!;
  const space = BOARD[player.position];
  let next = { ...state, phase: 'end' as GameState['phase'] };
  if (space.kind === 'go-to-jail') {
    next = replacePlayer(next, { ...player, position: 10, jailed: true, jailTurns: 0 });
    return note(next, `${player.name} was sent to the station house.`, 'event');
  }
  if (space.kind === 'tax') return note(charge(next, player, space.tax ?? 75), `${player.name} paid the ${space.name.toLowerCase()}.`, 'expense', space.tax ?? 75);
  if (space.kind === 'chance' || space.kind === 'community') return drawCard(next, player, space.kind);
  if (['property', 'transport', 'utility'].includes(space.kind)) {
    const ownerId = next.owners[space.id];
    if (!ownerId) return { ...note(next, `${player.name} arrived at ${space.name}.`, 'property'), phase: 'decision', pendingSpace: space.id };
    if (ownerId !== playerId) {
      const amount = rentFor(next, space.id, diceTotal);
      const owner = next.players.find(p => p.id === ownerId)!;
      next = charge(next, player, amount, owner);
      return note(next, `${player.name} paid ${owner.name} ${amount} in rent at ${space.name}.`, 'expense', amount);
    }
  }
  return note(next, `${player.name} stopped at ${space.name}.`, 'system');
}
const chanceCards = [
  { text: 'A grateful neighbor leaves you a festive tip.', cash: 100_000 }, { text: 'Your sleigh needs a quick repair.', cash: -50_000 }, { text: 'Take a shortcut to Yuletide Square.', move: 0, salary: true },
  { text: 'Ride the Northstar Rail to its platform.', moveTo: 5 }, { text: 'A snowdrift sends you to the station house.', jail: true }, { text: 'Advance to the Winter Palace Gardens.', moveTo: 37 },
];
const communityCards = [
  { text: 'The town winter fund sends a little cheer your way.', cash: 100_000 }, { text: 'A forgotten scarf has a reward tucked inside.', cash: 50_000 }, { text: 'Your heating bill arrives early.', cash: -50_000 },
  { text: 'Collect a holiday bonus from the town square.', cash: 150_000 }, { text: 'You found a station-house key in your coat pocket.', card: true },
];
export function applyEventCard(state: GameState, playerId: string, type: 'chance' | 'community', cardIndex: number): GameState {
  const player = state.players.find(p => p.id === playerId);
  if (!player || player.bankrupt) throw new Error('That player cannot draw a card.');
  const deck = type === 'chance' ? chanceCards : communityCards;
  const card = deck[cardIndex];
  if (!card) throw new Error('That card does not exist.');
  let next = note(state, `${type === 'chance' ? 'Snowfall surprise' : 'Winter fund'}: ${card.text}`, 'event');
  if ('cash' in card && card.cash) {
    next = card.cash > 0 ? replacePlayer(next, { ...player, cash: player.cash + card.cash }) : charge(next, player, -card.cash);
    next = note(next, `${player.name} ${card.cash > 0 ? 'received' : 'paid'} ${Math.abs(card.cash)}.`, card.cash > 0 ? 'income' : 'expense', Math.abs(card.cash));
  }
  if ('card' in card) next = replacePlayer(next, { ...player, getOutCards: player.getOutCards + 1 });
  if ('jail' in card && card.jail) return note(replacePlayer(next, { ...player, position: 10, jailed: true, jailTurns: 0 }), `${player.name} is off to the station house.`, 'event');
  if ('moveTo' in card && card.moveTo !== undefined) {
    const moved = replacePlayer(next, { ...next.players.find(p => p.id === player.id)!, position: card.moveTo });
    return land(moved, player.id, 0);
  }
  if ('move' in card && card.salary) {
    const moved = replacePlayer(next, { ...next.players.find(p => p.id === player.id)!, position: 0, cash: next.players.find(p => p.id === player.id)!.cash + salary });
    return note(moved, `${player.name} collected ${salary} at Yuletide Square.`, 'income', salary);
  }
  return next;
}
function drawCard(state: GameState, player: Player, type: 'chance' | 'community'): GameState {
  const length = type === 'chance' ? chanceCards.length : communityCards.length;
  return applyEventCard(state, player.id, type, Math.floor(Math.random() * length));
}

export function dispatch(state: GameState, action: GameAction): GameState {
  if (state.phase === 'over') throw new Error('This game has ended.');
  const actorId = ('playerId' in action ? action.playerId : action.type === 'TRADE' ? action.fromId : state.players[state.activePlayer]?.id) ?? '';
  if (action.type !== 'TRADE' && !active(state, actorId)) throw new Error('It is not this player’s turn.');
  if (action.type === 'TRADE') {
    const from = state.players.find(p => p.id === action.fromId); const to = state.players.find(p => p.id === action.toId);
    const give = action.giveProperties ?? (action.giveProperty === undefined ? [] : [action.giveProperty]);
    const receive = action.receiveProperties ?? (action.receiveProperty === undefined || action.receiveProperty < 0 ? [] : [action.receiveProperty]);
    const receiveCash = action.receiveCash ?? 0;
    if (!from || !to || from.bankrupt || to.bankrupt || from.id === to.id || (!give.length && !receive.length && !action.cash && !receiveCash) || new Set(give).size !== give.length || new Set(receive).size !== receive.length || give.some(id => !from.properties.includes(id) || (state.houses[id] ?? 0) > 0 || state.hotels[id]) || receive.some(id => !to.properties.includes(id) || (state.houses[id] ?? 0) > 0 || state.hotels[id]) || !Number.isInteger(action.cash) || action.cash < 0 || !Number.isInteger(receiveCash) || receiveCash < 0 || from.cash < action.cash || to.cash < receiveCash) throw new Error('That trade cannot be completed.');
    const fromProps = from.properties.filter(id => !give.includes(id)).concat(receive);
    const toProps = to.properties.filter(id => !receive.includes(id)).concat(give);
    const owners = { ...state.owners };
    give.forEach(id => { owners[id] = to.id; }); receive.forEach(id => { owners[id] = from.id; });
    let next = { ...state, owners };
    next = replacePlayer(next, { ...from, cash: from.cash - action.cash + receiveCash, properties: fromProps });
    next = replacePlayer(next, { ...to, cash: to.cash + action.cash - receiveCash, properties: toProps });
    return note(next, `${from.name} and ${to.name} completed a trade.`, 'trade', action.cash + receiveCash);
  }
  if (action.type === 'PASS') {
    if (state.phase !== 'decision' || state.pendingSpace !== action.spaceId) throw new Error('There is no property decision to pass.');
    const bidders = state.players.map((p, i) => ({ p, i })).filter(({ p }) => !p.bankrupt && p.id !== actorId);
    if (!bidders.length) return note({ ...state, phase: 'end', pendingSpace: undefined }, `${state.players[state.activePlayer].name} passed on ${BOARD[action.spaceId].name}.`, 'system');
    return note({ ...state, phase: 'auction', pendingSpace: undefined, auction: { spaceId: action.spaceId, sellerId: actorId, highBid: 0, passed: [] }, activePlayer: bidders[0].i }, `${state.players[state.activePlayer].name} opened bidding for ${BOARD[action.spaceId].name}.`, 'trade');
  }
  if (action.type === 'BID' || action.type === 'PASS_AUCTION') {
    const auction = state.auction;
    if (state.phase !== 'auction' || !auction || auction.sellerId === actorId || auction.passed.includes(actorId)) throw new Error('You are not an active bidder.');
    if (action.type === 'BID' && (!Number.isInteger(action.amount) || action.amount < Math.max(10_000, auction.highBid + 10_000) || action.amount > state.players[state.activePlayer].cash)) throw new Error('Bid at least €10k above the current bid and within your balance.');
    const passed = action.type === 'PASS_AUCTION' ? [...auction.passed, actorId] : auction.passed;
    const nextAuction = { ...auction, passed, ...(action.type === 'BID' ? { highBid: action.amount, highBidderId: actorId } : {}) };
    const eligible = state.players.map((p, i) => ({ p, i })).filter(({ p }) => !p.bankrupt && p.id !== auction.sellerId && !passed.includes(p.id));
    if (!eligible.length) {
      let next: GameState = { ...state, auction: undefined, phase: 'end', activePlayer: state.players.findIndex(p => p.id === auction.sellerId) };
      if (nextAuction.highBidderId) {
        const winner = next.players.find(p => p.id === nextAuction.highBidderId)!;
        const seller = next.players.find(p => p.id === auction.sellerId)!;
        next = replacePlayer(next, { ...winner, cash: winner.cash - nextAuction.highBid, properties: [...winner.properties, auction.spaceId] });
        next = replacePlayer(next, { ...seller, cash: seller.cash + nextAuction.highBid });
        next = { ...next, owners: { ...next.owners, [auction.spaceId]: winner.id } };
        return note(next, `${winner.name} won ${BOARD[auction.spaceId].name} at auction for ${nextAuction.highBid}.`, 'property', nextAuction.highBid);
      }
      return note(next, `The auction for ${BOARD[auction.spaceId].name} closed without a bid.`, 'system');
    }
    const afterCurrent = [...eligible].sort((a, b) => ((a.i - state.activePlayer + state.players.length) % state.players.length) - ((b.i - state.activePlayer + state.players.length) % state.players.length));
    return note({ ...state, auction: nextAuction, activePlayer: afterCurrent[0].i }, action.type === 'BID' ? `${state.players[state.activePlayer].name} bid ${action.amount} for ${BOARD[auction.spaceId].name}.` : `${state.players[state.activePlayer].name} passed on ${BOARD[auction.spaceId].name}.`, action.type === 'BID' ? 'trade' : 'system', action.type === 'BID' ? action.amount : undefined);
  }
  const player = state.players.find(p => p.id === actorId)!;
  switch (action.type) {
    case 'ROLL': {
      if (state.phase !== 'roll') throw new Error('You cannot roll right now.');
      const dice: [number, number] = action.dice ?? [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      if (dice.some(d => !Number.isInteger(d) || d < 1 || d > 6)) throw new Error('Dice must be whole numbers between 1 and 6.');
      const doubles = dice[0] === dice[1];
      if (player.jailed) {
        if (doubles) {
          const total = dice[0] + dice[1];
          const released = replacePlayer(state, { ...player, jailed: false, jailTurns: 0, position: (10 + total) % 40 });
          return land({ ...released, lastRoll: { dice, total, doubles }, phase: 'roll' }, player.id, total);
        }
        const turns = player.jailTurns + 1;
        if (turns < 3) return note({ ...replacePlayer(state, { ...player, jailTurns: turns }), phase: 'end', lastRoll: { dice, total: dice[0] + dice[1], doubles } }, `${player.name} remains at the station house.`, 'event');
        const total = dice[0] + dice[1];
        const paid = charge(replacePlayer(state, { ...player, jailed: false, jailTurns: 0, position: (10 + total) % 40 }), player, GAME_ECONOMY.jailFine);
        return land({ ...paid, lastRoll: { dice, total, doubles } }, player.id, total);
      }
      const doublesCount = doubles ? state.doublesCount + 1 : 0;
      if (doublesCount >= 3) {
        const jailed = replacePlayer(state, { ...player, position: 10, jailed: true, jailTurns: 0 });
        return note({ ...jailed, doublesCount: 0, lastRoll: { dice, total: dice[0] + dice[1], doubles }, phase: 'end' }, `${player.name} rolled three doubles and went to the station house.`, 'event');
      }
      const total = dice[0] + dice[1]; const position = (player.position + total) % 40;
      const passedStart = player.position + total >= 40;
      let next = replacePlayer(state, { ...player, position, cash: player.cash + (passedStart ? salary : 0) });
      if (passedStart) next = note(next, `${player.name} collected ${salary} passing Yuletide Square.`, 'income', salary);
      return land({ ...next, lastRoll: { dice, total, doubles }, doublesCount }, player.id, total);
    }
    case 'BUY': {
      if (state.phase !== 'decision' || state.pendingSpace !== action.spaceId) throw new Error('That property is not available to buy.');
      const space = BOARD[action.spaceId];
      if (!space.price || state.owners[space.id] || player.cash < space.price) throw new Error('You cannot afford this property.');
      let next = replacePlayer(state, { ...player, cash: player.cash - space.price, properties: [...player.properties, space.id] });
      next = { ...next, owners: { ...next.owners, [space.id]: player.id }, phase: 'end', pendingSpace: undefined };
      return note(next, `${player.name} bought ${space.name} for ${space.price}.`, 'property', space.price);
    }
    case 'BUILD': {
      const space = BOARD[action.spaceId]; const amount = state.houses[action.spaceId] ?? 0; const group = space.group;
      if (state.phase !== 'end' || !group || state.owners[action.spaceId] !== player.id || !ownsGroup(state, player, group) || state.hotels[action.spaceId] || player.cash < (space.buildCost ?? 0) || amount >= 4) throw new Error('You cannot build there yet. Own the whole district and have enough cash.');
      let next = replacePlayer(state, { ...player, cash: player.cash - (space.buildCost ?? 0) });
      const minBuildings = Math.min(...GROUP_SPACES[group].map(id => (state.houses[id] ?? 0) + (state.hotels[id] ? 5 : 0)));
      if (amount + 1 > minBuildings + 1) throw new Error('Build evenly across your district.');
      if (amount === 3) next = { ...next, hotels: { ...next.hotels, [space.id]: true }, houses: { ...next.houses, [space.id]: 0 } };
      else next = { ...next, houses: { ...next.houses, [space.id]: amount + 1 } };
      return note(next, `${player.name} improved ${space.name}.`, 'property', space.buildCost ?? 0);
    }
    case 'PAY_JAIL':
      if (state.phase !== 'roll' || !player.jailed || player.cash < GAME_ECONOMY.jailFine) throw new Error('You cannot pay to leave the station house now.');
      return note({ ...replacePlayer(state, { ...player, cash: player.cash - GAME_ECONOMY.jailFine, jailed: false, jailTurns: 0 }), phase: 'roll' }, `${player.name} paid ${GAME_ECONOMY.jailFine} to leave the station house.`, 'expense', GAME_ECONOMY.jailFine);
    case 'USE_CARD':
      if (state.phase !== 'roll' || !player.jailed || player.getOutCards < 1) throw new Error('No station-house pass is available now.');
      return note({ ...replacePlayer(state, { ...player, jailed: false, jailTurns: 0, getOutCards: player.getOutCards - 1 }), phase: 'roll' }, `${player.name} used a station-house pass.`, 'event');
    case 'END_TURN': {
      if (state.phase !== 'end') throw new Error('Finish the current action first.');
      if (state.lastRoll?.doubles && state.doublesCount > 0 && !player.jailed) return note({ ...state, phase: 'roll' }, `${player.name} rolled doubles and goes again.`, 'system');
      let index = state.activePlayer; let spins = 0;
      do { index = (index + 1) % state.players.length; spins++; } while (state.players[index].bankrupt && spins <= state.players.length);
      return { ...state, activePlayer: index, phase: 'roll', doublesCount: 0, lastRoll: undefined, turn: state.turn + 1 };
    }
  }
  throw new Error('Unsupported game action.');
}

export function currentPlayer(state: GameState) { return state.players[state.activePlayer]; }
export { rentFor as calculateRent, ownsGroup as hasMonopoly };
