import { create } from 'zustand';
import { createGame, dispatch } from './engine';
import type { GameAction, GameState } from './types';

interface Store { game: GameState | null; error: string; sound: boolean; start: (names: string[]) => void; act: (action: GameAction) => void; setGame: (game: GameState | null) => void; toggleSound: () => void; }
export const useGame = create<Store>((set, get) => ({
  game: null, error: '', sound: true,
  start: (names) => { try { set({ game: createGame(names), error: '' }); } catch (e) { set({ error: e instanceof Error ? e.message : 'Could not start the game.' }); } },
  act: (action) => { const game = get().game; if (!game) return; try { set({ game: dispatch(game, action), error: '' }); } catch (e) { set({ error: e instanceof Error ? e.message : 'That move is not allowed.' }); } },
  setGame: (game) => set({ game }), toggleSound: () => set(s => ({ sound: !s.sound })),
}));
