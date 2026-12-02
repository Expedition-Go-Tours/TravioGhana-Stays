import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expectNoHorizontalOverflow, expectTapTargets } from './helpers';

/**
 * Property detail page (/stays/properties/:id) at each screen size. Mock
 * dataset only. Below `md` (the mobile project) the page is phone-first:
 * collapsed sections, a photo carousel and a sticky Edit listing bar.
 */
const PATH = '/stays/properties/p1';
const SECTIONS = [
  'About this property',
  'Listing and booking settings',
  'Rooms',
  'Amenities and services',
  'Where guests sleep',
  'Pricing and rate-plan settings',
  'Availability',
  'House rules',
  'Host profile',
  'Location',
];
/** Local, distinct images so the carousel has something to swipe. */
const PHOTOS = [1, 2, 3].map((n) => `/icons/v2/android-chrome-512x512.png?photo=${n}`);

async function ready(page: Page) {
  await page.goto(PATH);
  await expect(page.getByRole('heading', { level: 1, name: 'Akwaaba Coast Hotel' })).toBeVisible();
}

/** Give p1 three photos through the in-browser mock store (persisted to localStorage). */
async function withPhotos(page: Page) {
  await ready(page);
  await page.evaluate(async (photos) => {
    // Same module URL the dev server gave the app, so this is the app's store.
    const storeUrl = '/src/features/stays/mock/store.ts';
    const { staysMock } = await import(/* @vite-ignore */ storeUrl);
    await staysMock.updateProperty('p1', { photos });
  }, PHOTOS);
  await ready(page);
}

async function axeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

const isMobile = (name: string) => name === 'mobile';

test('fits the screen, meets tap-target size and has no axe violations', async ({ page }, info) => {
  await ready(page);
  await expectNoHorizontalOverflow(page);
  await expectTapTargets(page, 'main');
  expect(await axeViolations(page)).toEqual([]);

  if (isMobile(info.project.name)) {
    for (const title of SECTIONS) await page.getByRole('button', { name: title, exact: true }).click();
    await expectNoHorizontalOverflow(page);
    await expectTapTargets(page, 'main');
    expect(await axeViolations(page)).toEqual([]);
  }
});

test('phone: nothing scrolls sideways at 360px with every section open', async ({ page }, info) => {
  test.skip(!isMobile(info.project.name), 'phone layout only');
  await page.setViewportSize({ width: 360, height: 740 });
  await withPhotos(page);
  await expectNoHorizontalOverflow(page);
  for (const title of SECTIONS) await page.getByRole('button', { name: title, exact: true }).click();
  await expectNoHorizontalOverflow(page);
  await expectTapTargets(page, 'main');
});

test('every labelled field has an icon tile', async ({ page }) => {
  await ready(page);
  const overview = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Overview' }) });
  await expect(overview.getByTestId('fact-icon')).toHaveCount(6);
  const houseRules = page.locator('section').filter({ has: page.getByRole('heading', { name: 'House rules' }) });
  await expect(houseRules.getByTestId('fact-icon')).toHaveCount(7);
});

test('phone: sections start collapsed and expand on tap', async ({ page }, info) => {
  test.skip(!isMobile(info.project.name), 'phone layout only');
  await ready(page);

  for (const title of SECTIONS) {
    await expect(page.getByRole('button', { name: title, exact: true })).toHaveAttribute('aria-expanded', 'false');
  }
  await expect(page.getByText('No smoking')).toBeHidden();

  const toggle = page.getByRole('button', { name: 'House rules', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('No smoking')).toBeVisible();
});

test('phone: Edit listing is pinned to the bottom, not in the header', async ({ page }, info) => {
  test.skip(!isMobile(info.project.name), 'phone layout only');
  await ready(page);

  const bar = page.getByTestId('edit-listing-bar');
  await expect(bar).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit listing', exact: true })).toHaveCount(1);

  const viewport = page.viewportSize()!;
  const box = (await bar.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(viewport.height);

  // Still pinned after scrolling to the end of the page.
  await page.mouse.wheel(0, 5000);
  const after = (await bar.boundingBox())!;
  expect(Math.round(after.y + after.height)).toBe(viewport.height);

  await bar.getByRole('button', { name: 'Edit listing', exact: true }).click();
  await expect(page).toHaveURL(/\/stays\/properties\/build\/p1$/);
});

test('phone: photos swipe in a carousel and in the full-screen viewer', async ({ page }, info) => {
  test.skip(!isMobile(info.project.name), 'phone layout only');
  await withPhotos(page);

  const carousel = page.getByRole('region', { name: 'Property photos' });
  const counter = page.getByTestId('photo-carousel-counter');
  await expect(carousel.getByRole('button', { name: /Open photo/ })).toHaveCount(3);
  await expect(counter).toHaveText('1 / 3');

  await page.getByTestId('photo-carousel-track').evaluate((track) => {
    track.scrollTo({ left: track.clientWidth * 2, behavior: 'instant' });
  });
  await expect(counter).toHaveText('3 / 3');

  await carousel.getByRole('button', { name: 'Open photo 2' }).click();
  const dialog = page.getByRole('dialog', { name: /Photos of Akwaaba Coast Hotel/ });
  await expect(dialog.getByText('2 / 3')).toBeVisible();

  await dialog.evaluate((el) => {
    const touch = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(300)], changedTouches: [touch(300)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch(80)] }));
  });
  await expect(dialog.getByText('3 / 3')).toBeVisible();
});

test('tablet and desktop: every section is open and there is no sticky bar', async ({ page }, info) => {
  test.skip(isMobile(info.project.name), 'tablet and desktop only');
  await withPhotos(page);

  await expect(page.locator('main').getByRole('button', { expanded: false })).toHaveCount(0);
  await expect(page.getByText('No smoking')).toBeVisible();
  await expect(page.getByRole('link', { name: /Open in Google Maps/ })).toBeVisible();
  await expect(page.getByTestId('edit-listing-bar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit listing', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Property photos' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open photo 2' })).toBeVisible();
});
