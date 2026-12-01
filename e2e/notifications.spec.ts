import { test, expect } from '@playwright/test';

/**
 * Notifications must land on the record that raised them, not just the page
 * that contains it.
 */
test('a notification card opens the exact source record', async ({ page }) => {
  await page.goto('/stays/notifications');
  await page.locator('[data-notification-card="notif-4"]').click();

  await expect(page).toHaveURL(/\/stays\/reviews\?reviewId=v1/);
  await expect(page.locator('#review-v1')).toHaveClass(/ring-2/);
});
