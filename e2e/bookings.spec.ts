import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { differenceInCalendarMonths, format, parse, parseISO } from 'date-fns';
import { expectNoHorizontalOverflow, expectTapTargets } from './helpers';

/**
 * Bookings at each screen size: a card list with inline details instead of a
 * modal panel. Mock dataset only.
 */
async function ready(page: Page, path = '/stays/bookings') {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Reservations' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^All\s*15$/ })).toBeVisible();
}

const bookingRow = (page: Page) => page.getByRole('listitem', {
  name: 'Open reservation TRS-739182-002 for Kwame Agyeman',
});
const details = (page: Page, guest: string) => page.getByRole('region', {
  name: `Reservation details for ${guest}`,
});

/** Open a DatePicker in `scope` and click the target day. */
async function pickDate(page: Page, scope: Locator, label: string, iso: string) {
  await scope.getByLabel(label).click();
  // A previous picker may still be running its closing animation.
  const calendar = page.locator('[role="dialog"][aria-label="Choose date"][data-state="open"]');
  const target = parseISO(iso);
  const caption = (await calendar.getByRole('status').textContent()) ?? '';
  const shownMonth = parse(caption, 'LLLL yyyy', new Date());
  const months = differenceInCalendarMonths(target, shownMonth);
  const nav = months > 0 ? 'Go to the Next Month' : 'Go to the Previous Month';
  for (let step = 0; step < Math.abs(months); step += 1) {
    await calendar.getByRole('button', { name: nav }).click();
  }
  // A target that is today is announced as "Today, <date>".
  await calendar.getByRole('button', { name: new RegExp(format(target, 'PPPP')) }).click();
  await expect(page.locator('[role="dialog"][aria-label="Choose date"]')).toHaveCount(0);
}

test('a card expands inline; the caret collapses it again', async ({ page }) => {
  await ready(page);
  const row = bookingRow(page);
  await row.focus();
  await page.keyboard.press('Enter');

  const panel = details(page, 'Kwame Agyeman');
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/bookingId=TG-S-20494/);
  await expect(panel.getByRole('button', { name: 'Confirm reservation' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectTapTargets(page, 'main');

  const caret = page.getByRole('button', { name: 'Show details for Kwame Agyeman' });
  await expect(caret).toHaveAttribute('aria-expanded', 'true');
  await caret.click();
  await expect(panel).toHaveCount(0);
  await expect(page).not.toHaveURL(/bookingId=/);
  await expect(caret).toHaveAttribute('aria-expanded', 'false');
});

test('confirming a booking updates its status and the New tab count', async ({ page }) => {
  // Opened from a deep link: the matching card expands inline.
  await page.goto('/stays/bookings?bookingId=TG-S-20494');
  const panel = details(page, 'Kwame Agyeman');
  await panel.getByRole('button', { name: 'Confirm reservation' }).click();
  await expect(panel.getByRole('button', { name: 'Check in guest' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^New\s*2$/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^Confirmed\s*6$/ })).toBeVisible();
});

test('filters apply from the sheet and show as removable chips', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter reservations' });
  // Sarah (Oct 4) and Kwame (Oct 10) have fixed seed dates; others move with today.
  await pickDate(page, sheet, 'From', '2026-10-04');
  await pickDate(page, sheet, 'To', '2026-10-10');
  await sheet.getByRole('button', { name: 'Show 3 reservations' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText(/^3 reservations/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Remove filter: Check-in from/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('the toolbar and tabs fit the screen and meet tap-target size', async ({ page }) => {
  await ready(page);
  await expectNoHorizontalOverflow(page);
  await expectTapTargets(page, 'main');
});

test('no axe violations on the page or the booking panel', async ({ page }) => {
  await ready(page);
  const scan = async (scope: string) => {
    const results = await new AxeBuilder({ page })
      .include(scope)
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  };
  expect(await scan('main')).toEqual([]);

  await bookingRow(page).click();
  const panel = details(page, 'Kwame Agyeman');
  await expect(panel).toBeVisible();
  expect(await scan('[role="region"]')).toEqual([]);
});

test('cancelling a reservation adds a cancellation notification', async ({ page }) => {
  await page.goto('/stays/bookings?bookingId=TG-S-20494');
  const panel = details(page, 'Kwame Agyeman');
  await panel.getByRole('button', { name: 'Cancel reservation' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Cancel this reservation?' });
  await confirm.getByRole('button', { name: 'Cancel reservation' }).click();

  await expect(page.getByRole('button', { name: /Notifications, 5 unread/ })).toBeVisible();
  await page.goto('/stays/notifications');
  await expect(page.getByText('Reservation cancelled').first()).toBeVisible();
  await expect(page.getByText(/TRS-739182-002 for Kwame Agyeman was cancelled/)).toBeVisible();
});
