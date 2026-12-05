import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { useGame } from '../game/store';

describe('game setup journey', () => {
  beforeEach(() => useGame.getState().setGame(null));
  it('starts a local game and rolls a turn', () => {
    render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: /start a new game/i }));
    fireEvent.change(screen.getByLabelText('Player 1 name'), { target: { value: 'Noel' } });
    fireEvent.change(screen.getByLabelText('Player 2 name'), { target: { value: 'Mira' } });
    fireEvent.click(screen.getByRole('button', { name: /set up the board/i }));
    expect(screen.getByRole('grid', { name: /yuletide city game board/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Noel is up/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /roll the dice/i }));
    expect(useGame.getState().game?.lastRoll).toBeDefined();
  });
});
