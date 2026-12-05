import { expect, test } from '@playwright/test';

test('start a local game and complete a turn', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /start a new game/i }).click();
  await page.getByLabel('Player 1 name').fill('Noel');
  await page.getByLabel('Player 2 name').fill('Mira');
  await page.getByRole('button', { name: /set up the board/i }).click();
  await expect(page.getByRole('grid', { name: /yuletide city game board/i })).toBeVisible();
  await page.getByRole('button', { name: /roll the dice/i }).click();
  for (let action = 0; action < 8; action++) {
    const cardClose = page.getByRole('button', { name: /on we go/i });
    if (await cardClose.isVisible().catch(() => false)) { await cardClose.click(); continue; }
    const jailRoll = page.getByRole('button', { name: /try for doubles/i });
    if (await jailRoll.isVisible().catch(() => false)) { await jailRoll.click(); continue; }
    const rollAgain = page.getByRole('button', { name: /roll the dice/i });
    if (await rollAgain.isVisible().catch(() => false)) { await rollAgain.click(); continue; }
    if (await page.getByRole('button', { name: /buy for/i }).isVisible().catch(() => false)) await page.getByRole('button', { name: /let it go/i }).click();
    if (await page.getByRole('button', { name: /roll again/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /roll again/i }).click();
      continue;
    }
    const endTurn = page.getByRole('button', { name: /end turn/i });
    if (await endTurn.isVisible().catch(() => false)) { await endTurn.click(); break; }
  }
  await expect(page.getByRole('heading', { name: /Mira is up/ })).toBeVisible();
});
