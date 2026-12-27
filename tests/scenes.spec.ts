import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { serveScenesDemo } from '../apps/web/src/scenes/demo/serve.ts';
import type { SceneState } from '../apps/web/src/scenes/settings.ts';

// The scenes on their own demo page, before the reader uses them.
test.describe.configure({ timeout: 60_000 });

const ids = ['rain', 'library', 'forest', 'midnight'] as const;
const sizes = { desktop: { width: 1440, height: 900 }, tablet: { width: 1024, height: 768 }, phone: { width: 390, height: 844 } };

let server: Awaited<ReturnType<typeof serveScenesDemo>>;
test.beforeAll(async () => {
  const { project, workerIndex } = test.info();
  server = await serveScenesDemo(join(project.outputDir, `scenes-demo-${workerIndex}`));
});
test.afterAll(() => server?.close());

async function open(page: Page, query = '') {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto(`${server.url}?${query}`);
  await page.waitForFunction(() => 'scenesDemo' in window);
  return problems;
}
const mix = { picture: 'none', tint: 'none', strength: 40, sound: 'none', volume: 60 } as const;
const set = (page: Page, change: Partial<SceneState>) => page.evaluate((next) => window.scenesDemo.set(next), change);
const show = async (page: Page, picture: SceneState['mix']['picture']) => {
  await set(page, { mix: { ...mix, picture } });
  await expect(page.locator(`.scene-frame > img[data-loaded][src*="${picture}-"]`)).toBeVisible();
};
const audio = (page: Page) => page.evaluate(() => window.scenesDemo.contexts.map(({ state }) => state));
const urls = (page: Page) => page.evaluate(() => window.scenesDemo.urls.size);
const group = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const saidIn = (region: Locator) => region.locator('.scene-player p');

test.describe('pictures', () => {
  test('fill the reading area in every size, from this site only', async ({ page }) => {
    const problems = await open(page);
    const hosts = new Set<string>();
    page.on('request', (request) => hosts.add(new URL(request.url()).host));
    for (const [name, size] of Object.entries(sizes)) {
      await page.setViewportSize(size);
      for (const id of ids) {
        await show(page, id);
        await expect(page.locator('.scene-frame > img[data-loaded]')).toHaveAttribute('src', name === 'phone' ? /tall/ : /wide/);
        const { frame, desk, natural, hidden } = await page.evaluate(() => {
          const box = (selector: string) => {
            const { left, top, right, bottom } = document.querySelector(selector)!.getBoundingClientRect();
            return { left, top, right, bottom };
          };
          const image = document.querySelector<HTMLImageElement>('.scene-frame > img')!;
          return {
            frame: box('.scene-frame'), desk: box('.demo-desk'), natural: [image.naturalWidth, image.naturalHeight],
            hidden: document.querySelector('.scene-backdrop')?.getAttribute('aria-hidden'),
          };
        });
        expect(hidden).toBe('true');
        expect(natural).toEqual(name === 'phone' ? [900, 1620] : [1920, 1200]);
        expect(frame.left).toBeLessThanOrEqual(desk.left + 0.5);
        expect(frame.top).toBeLessThanOrEqual(desk.top + 0.5);
        expect(frame.right).toBeGreaterThanOrEqual(desk.right - 0.5);
        expect(frame.bottom).toBeGreaterThanOrEqual(desk.bottom - 0.5);
      }
    }
    expect([...hosts]).toEqual([new URL(server.url).host]);
    expect(problems).toEqual([]);
  });

  test('move with position and opacity only', async ({ page }) => {
    await open(page);
    for (const id of ids) {
      await show(page, id);
      const changed = await page.evaluate(() => [...new Set(document.getAnimations()
        .filter((animation) => 'animationName' in animation)
        .flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame))))]);
      expect(changed.filter((name) => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'opacity'].includes(name))).toEqual([]);
      expect(changed).toContain('opacity');
    }
  });

  test('stand still when the device or the user asks for it', async ({ page }) => {
    const moving = () => page.evaluate(() => document.getAnimations().filter((animation) => 'animationName' in animation).length);
    await open(page, 'panel');
    await show(page, 'rain');
    expect(await moving()).toBeGreaterThan(5);
    await page.getByLabel('Moving picture').uncheck();
    expect(await moving()).toBe(0);
    await page.getByLabel('Moving picture').check();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.getByLabel('Moving picture')).toBeDisabled();
    await expect(page.getByText('asks for reduced motion')).toBeVisible();
    for (const id of ids) {
      await show(page, id);
      expect(await moving()).toBe(0);
    }
  });

  test('leave their colours when the file is missing', async ({ page }) => {
    await page.route(/rain-wide/, (route) => route.abort());
    await open(page);
    await set(page, { mix: { ...mix, picture: 'rain' } });
    await expect(page.locator('.scene-frame > img')).toHaveCount(1);
    await page.waitForTimeout(300);
    await expect(page.locator('.scene-frame > img')).toHaveCSS('opacity', '0');
    await expect(page.locator('.scene-backdrop')).toHaveCSS('background-image', /linear-gradient/);
    // The next picture is not affected.
    await show(page, 'forest');
  });

  test('keep text on top of them readable', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const lowest: number[] = [];
    for (const query of ['empty', 'empty&dark']) {
      await page.emulateMedia({ colorScheme: query.includes('dark') ? 'dark' : 'light' });
      await open(page, query);
      const plate = page.locator('.scene-plate');
      const ink = await plate.evaluate((element) => getComputedStyle(element).color);
      await page.addStyleTag({ content: '.scene-plate { color: transparent !important; inline-size: 95%; block-size: 95%; box-sizing: border-box; }' });
      for (const id of ids) {
        await show(page, id);
        await page.waitForTimeout(600);
        const shot = (await plate.screenshot()).toString('base64');
        lowest.push(await page.evaluate(async ([data, color]) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
          const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
          const context = canvas.getContext('2d')!;
          const light = ([r = 0, g = 0, b = 0]: ArrayLike<number> & Iterable<number>) => {
            const [x, y, z] = [r, g, b].map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
            return 0.2126 * x + 0.7152 * y + 0.0722 * z;
          };
          context.fillStyle = color!;
          context.fillRect(0, 0, 1, 1);
          const text = light(context.getImageData(0, 0, 1, 1).data);
          context.drawImage(bitmap, 0, 0);
          const { data: pixels } = context.getImageData(12, 12, bitmap.width - 24, bitmap.height - 24);
          let low = 99;
          for (let at = 0; at < pixels.length; at += 4) {
            const ground = light(pixels.subarray(at, at + 3));
            low = Math.min(low, (Math.max(text, ground) + 0.05) / (Math.min(text, ground) + 0.05));
          }
          return low;
        }, [shot, ink]));
      }
    }
    console.log(`Lowest contrast on the plate: ${lowest.map((value) => value.toFixed(1)).join(', ')}`);
    expect(Math.min(...lowest)).toBeGreaterThan(7);
  });
});

test.describe('sound', () => {
  test.skip(({ browserName }) => browserName === 'webkit' && process.platform === 'win32', 'This WebKit build has no Web Audio.');

  test('begins with a user action, sleeps while muted and ends with the reader', async ({ page }) => {
    await open(page, 'panel');
    const sound = group(page, 'Sound');
    // A stored choice alone makes no sound.
    await set(page, { mix: { ...mix, sound: 'rain' } });
    await group(page, 'Scenes').getByRole('button', { name: 'Forest retreat' }).click();
    await expect(sound.getByLabel('Birds and leaves')).toBeChecked();
    await expect(saidIn(sound)).toHaveText('Off. It starts only when you press Play.');
    expect(await audio(page)).toEqual([]);

    await sound.getByRole('button', { name: 'Play' }).click();
    await expect(saidIn(sound)).toHaveText('Playing.');
    expect(await audio(page)).toEqual(['running']);
    // Another scene fades over inside the same context.
    await group(page, 'Scenes').getByRole('button', { name: 'Midnight focus' }).click();
    await expect(sound.getByLabel('Crickets at night')).toBeChecked();
    await expect(saidIn(sound)).toHaveText('Playing.');
    expect(await audio(page)).toEqual(['running']);

    await sound.getByRole('button', { name: 'Mute' }).click();
    await expect(saidIn(sound)).toHaveText('Muted.');
    await expect.poll(() => audio(page)).toEqual(['suspended']);
    await sound.getByRole('button', { name: 'Mute' }).click();
    await expect(saidIn(sound)).toHaveText('Playing.');
    expect(await audio(page)).toEqual(['running']);

    await page.getByRole('button', { name: 'Leave the reader' }).click();
    await expect.poll(() => audio(page)).toEqual(['closed']);
    await page.getByRole('button', { name: 'Open the reader' }).click();
    await page.waitForTimeout(500);
    expect(await audio(page)).toEqual(['closed']);
  });

  test('starts from its list, and Stop gives the device back', async ({ page }) => {
    await open(page, 'panel');
    const sound = group(page, 'Sound');
    await sound.getByLabel('Rain on the window').check();
    await expect(saidIn(sound)).toHaveText('Playing.');
    await sound.getByRole('button', { name: 'Stop' }).click();
    await expect(saidIn(sound)).toHaveText('Off. It starts only when you press Play.');
    await expect.poll(() => audio(page)).toEqual(['closed']);
    // Play unmutes, because pressing it means wanting to hear something.
    await sound.getByRole('button', { name: 'Mute' }).click();
    await sound.getByRole('button', { name: 'Play' }).click();
    await expect(saidIn(sound)).toHaveText('Playing.');
    await expect(sound.getByRole('button', { name: 'Mute' })).toHaveAttribute('aria-pressed', 'false');
    await sound.getByLabel('None').check();
    await expect.poll(() => audio(page)).toEqual(['closed', 'closed']);
  });

  test('comes back after an interruption and pauses in a hidden tab', async ({ page }) => {
    await open(page, 'panel');
    const sound = group(page, 'Sound');
    await sound.getByLabel('Rain on the window').check();
    await expect(saidIn(sound)).toHaveText('Playing.');
    // A phone call does the same to the context.
    await page.evaluate(() => window.scenesDemo.contexts[0]!.suspend());
    await expect(saidIn(sound)).toContainText('The device stopped the sound');
    await page.keyboard.press('Shift');
    await expect(saidIn(sound)).toHaveText('Playing.');
    // Some systems bring the sound back by themselves.
    await page.evaluate(() => window.scenesDemo.contexts[0]!.suspend());
    await expect(saidIn(sound)).toContainText('The device stopped the sound');
    await page.evaluate(() => window.scenesDemo.contexts[0]!.resume());
    await expect(saidIn(sound)).toHaveText('Playing.');

    const hide = (hidden: boolean) => page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await hide(true);
    await expect.poll(() => audio(page)).toEqual(['suspended']);
    await hide(false);
    await expect(saidIn(sound)).toHaveText('Playing.');
    await sound.getByLabel('Keep playing while this tab is hidden').check();
    await hide(true);
    await page.waitForTimeout(1200);
    expect(await audio(page)).toEqual(['running']);
  });

  test('says so when the browser cannot play it', async ({ page }) => {
    await open(page, 'panel');
    await page.evaluate(() => { window.AudioContext = class { constructor() { throw new Error('No audio'); } } as unknown as typeof AudioContext; });
    const sound = group(page, 'Sound');
    await sound.getByLabel('Rain on the window').check();
    await expect(saidIn(sound)).toHaveText('This browser cannot play the sounds. Reading works as usual.');
    await expect(sound.getByRole('button', { name: 'Play' })).toBeVisible();
  });

  for (const id of ids) {
    test(`renders ${id} softly, without clicks or clipping`, async ({ page }) => {
      await open(page);
      const result = await page.evaluate((name) => window.scenesDemo.measure(name, 45), id);
      console.log(JSON.stringify(result));
      expect(result.rms).toBeGreaterThan(-42);
      expect(result.rms).toBeLessThan(-28);
      expect(result.peak).toBeLessThan(-6);
      // It moves, but never jumps in loudness.
      expect(result.loudest - result.quietest).toBeGreaterThan(1);
      expect(result.loudest - result.quietest).toBeLessThan(14);
      expect(result.first).toBeLessThan(0.0001);
      expect(result.left).toBeLessThan(-80);
      // A click would be a larger jump than anything in the sound itself.
      for (const moment of ['start', 'volume', 'stop'] as const) expect(result.steps[moment]).toBeLessThanOrEqual(result.steps.usual);
      const [rumble = 0, low = 0, middle = 0, high = 0, bright = 0, hiss = 0] = result.bands;
      if (id === 'rain') expect(high + bright).toBeGreaterThan(25);
      if (id === 'library') expect(rumble + low).toBeGreaterThan(65);
      if (id === 'forest') expect(middle + high + bright).toBeGreaterThan(35);
      if (id === 'midnight') { expect(rumble + low).toBeGreaterThan(60); expect(bright).toBeGreaterThan(middle); }
      expect(hiss).toBeLessThan(20);
    });
  }
});

test.describe('own files', () => {
  /** Draws a picture in the page and returns its bytes. */
  const drawing = async (page: Page, width: number, height: number, type: string) => Buffer.from(await page.evaluate(async ([w, h, format]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#336699';
    context.fillRect(0, 0, w, h);
    context.fillStyle = '#ffcc66';
    context.fillRect(w / 4, h / 4, w / 5, h / 5);
    const bytes = new Uint8Array(await (await new Promise<Blob>((resolve) => { canvas.toBlob((blob) => resolve(blob!), format, 1); })).arrayBuffer());
    let text = '';
    for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
    return btoa(text);
  }, [width, height, type] as const), 'base64');

  test('a picture is checked, made smaller and shown', async ({ page }) => {
    await open(page, 'panel');
    const region = group(page, 'Picture');
    const input = region.locator('input[type=file]');
    await input.setInputFiles({ name: 'My harbour.png', mimeType: 'image/png', buffer: await drawing(page, 4000, 3000, 'image/png') });
    await expect(region.getByText('“My harbour” was added and chosen.')).toBeVisible();
    await expect(region.getByRole('radio', { name: 'My harbour' })).toBeChecked();
    await expect(page.locator('.scene-frame > img[data-loaded]')).toBeVisible();
    const stored = await page.evaluate(async () => {
      const [id = ''] = window.scenesDemo.store.ids();
      const blob = await window.scenesDemo.store.get(id);
      const bitmap = await createImageBitmap(blob!);
      return { type: blob!.type, width: bitmap.width, height: bitmap.height };
    });
    expect(stored).toEqual({ type: 'image/webp', width: 2560, height: 1920 });
    await expect.poll(() => page.evaluate(() => (JSON.parse(sessionStorage.getItem('scenes-demo')!) as SceneState).files[0])).toMatchObject({ color: expect.stringMatching(/^#[3-5]/) });

    // One address for the backdrop and one for the preview. None stays after leaving.
    expect(await urls(page)).toBe(2);
    await page.getByRole('button', { name: 'Leave the reader' }).click();
    expect(await urls(page)).toBe(0);
    await page.getByRole('button', { name: 'Open the reader' }).click();
    await expect(page.locator('.scene-frame > img[data-loaded]')).toBeVisible();

    // The browser may clear a file. The colour of the picture stays, and the panel says what happened.
    await page.getByRole('button', { name: 'Leave the reader' }).click();
    await page.evaluate(async () => { for (const id of window.scenesDemo.store.ids()) await window.scenesDemo.store.remove(id); });
    await page.getByRole('button', { name: 'Open the reader' }).click();
    await expect(region.getByRole('radio', { name: 'My harbour (file not found)' })).toBeChecked();
    await expect(page.locator('.scene-backdrop')).toHaveCSS('background-color', /rgb\(/);
    await expect(page.locator('.scene-frame > img')).toHaveCount(0);

    await region.getByRole('button', { name: 'Remove My harbour' }).click();
    await expect(region.getByText('“My harbour” was removed.')).toBeVisible();
    await expect(input).toBeFocused();
    await expect(page.locator('.scene-backdrop')).toHaveCount(0);
    expect(await page.evaluate(() => window.scenesDemo.store.ids())).toEqual([]);
    expect(await urls(page)).toBe(0);
  });

  test('JPEG and WebP work whatever the name says', async ({ page }) => {
    await open(page, 'panel');
    const region = group(page, 'Picture');
    for (const [name, type] of [['photo.txt', 'image/jpeg'], ['lossless.png', 'image/webp']] as const) {
      await region.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer: await drawing(page, 300, 700, type) });
      await expect(region.getByText(`“${name.split('.')[0]}” was added and chosen.`)).toBeVisible();
    }
    await expect.poll(() => page.evaluate(() => (JSON.parse(sessionStorage.getItem('scenes-demo')!) as SceneState).files
      .map((file) => file.kind === 'picture' && [file.width, file.height]))).toEqual([[300, 700], [300, 700]]);
  });

  test('other and damaged pictures are refused with a reason', async ({ page, browserName }) => {
    await open(page, 'panel');
    const region = group(page, 'Picture');
    const jpeg = await drawing(page, 900, 700, 'image/png');
    // A valid header that promises 400 megapixels.
    const bomb = Buffer.from(jpeg);
    bomb.writeUInt32BE(20_000, 16);
    bomb.writeUInt32BE(20_000, 20);
    const garbled = Buffer.concat([jpeg.subarray(0, 60), Buffer.alloc(400, 7)]);
    for (const [name, buffer, message] of [
      ['drawing.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'This is not a picture that can be used here'],
      ['page.jpg', Buffer.from('<!doctype html><script>alert(1)</script>'), 'This is not a picture that can be used here'],
      ['empty.png', Buffer.alloc(0), 'This file is empty.'],
      ['bomb.png', bomb, 'This picture has 400 megapixels. The limit is 50.'],
      ['tiny.png', await drawing(page, 20, 20, 'image/png'), 'This picture is too small'],
      // Firefox shows whatever it can read of a damaged picture instead of refusing it.
      ...(browserName === 'firefox' ? [] : [['garbled.png', garbled, 'This picture is damaged and cannot be opened.'] as const]),
    ] as const) {
      await region.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer });
      await expect(region.getByRole('alert')).toContainText(message);
    }
    expect(await page.evaluate(() => window.scenesDemo.store.ids())).toEqual([]);
    expect(await urls(page)).toBe(0);
  });

  test('a sound is checked, repeats and can be removed', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit' && process.platform === 'win32', 'This WebKit build has no Web Audio.');
    await open(page, 'panel');
    const region = group(page, 'Sound');
    const input = region.locator('input[type=file]');
    const wav = async (seconds: number, rate = 16_000) => Buffer.from(await page.evaluate(([length, hertz]) => window.scenesDemo.soundExample(length, 0.4, hertz), [seconds, rate] as const), 'base64');
    const good = await wav(3);
    for (const [name, buffer, message] of [
      ['page.mp3', Buffer.from('<html>'), 'This is not a sound that can be used here'],
      ['broken.ogg', Buffer.concat([Buffer.from('OggS'), Buffer.alloc(3000, 9)]), 'This sound is damaged'],
      ['short.wav', await wav(0.4), 'shorter than one second'],
      ['long.wav', await wav(320, 8000), 'longer than 5 minutes'],
    ] as const) {
      await input.setInputFiles({ name, mimeType: 'audio/mpeg', buffer });
      await expect(region.getByRole('alert')).toContainText(message);
    }
    await input.setInputFiles({ name: 'Stream.wav', mimeType: 'audio/wav', buffer: good });
    await expect(region.getByText('“Stream” was added and chosen.')).toBeVisible();
    expect(await audio(page)).toEqual([]);
    expect(await urls(page)).toBe(0);
    await page.evaluate(() => {
      const { store } = window.scenesDemo;
      const get = store.get.bind(store);
      Object.assign(window, { reads: 0 });
      store.get = (id) => { (window as unknown as { reads: number }).reads += 1; return get(id); };
    });
    // Choosing it again starts it, and reads the file once.
    await region.getByLabel('None').check();
    await region.getByRole('radio', { name: 'Stream' }).check();
    await expect(saidIn(region)).toHaveText('Playing.');
    expect(await page.evaluate(() => (window as unknown as { reads: number }).reads)).toBe(1);
    // Still there after the file would have ended.
    await page.waitForTimeout(3500);
    await expect(saidIn(region)).toHaveText('Playing.');

    // The file disappears behind the back of the settings.
    await region.getByRole('button', { name: 'Stop' }).click();
    await page.evaluate(async () => { for (const id of window.scenesDemo.store.ids()) await window.scenesDemo.store.remove(id); });
    await region.getByRole('button', { name: 'Play' }).click();
    await expect(saidIn(region)).toContainText('The sound file is no longer on this device.');
    await region.getByLabel('Birds and leaves').check();
    await expect(saidIn(region)).toHaveText('Playing.');
    await region.getByRole('button', { name: 'Remove Stream' }).click();
    await expect(region.getByRole('radio', { name: 'Stream' })).toHaveCount(0);
  });

  test('a full device is reported', async ({ page }) => {
    await open(page, 'panel');
    await page.evaluate(() => { window.scenesDemo.store.put = () => Promise.reject(new DOMException('Full', 'QuotaExceededError')); });
    const region = group(page, 'Picture');
    await region.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await drawing(page, 300, 300, 'image/png') });
    await expect(region.getByRole('alert')).toHaveText('There is not enough free space on this device for this file.');
    await expect(region.getByRole('radio', { name: 'a', exact: true })).toHaveCount(0);
  });
});

test.describe('panel', () => {
  test('mixes parts freely and keeps presets, with the keyboard alone', async ({ page }) => {
    await open(page, 'panel');
    await page.keyboard.press('Tab');
    await group(page, 'Scenes').getByRole('button', { name: 'Traditional library' }).focus();
    await page.keyboard.press('Enter');
    await expect(group(page, 'Picture').getByRole('radio', { name: 'Traditional library' })).toBeChecked();
    await group(page, 'Sound').getByRole('radio', { name: 'Quiet room with a fire' }).focus();
    await page.keyboard.press('ArrowUp');
    await expect(group(page, 'Sound').getByRole('radio', { name: 'Rain on the window' })).toBeChecked();
    await expect(group(page, 'Picture').getByRole('radio', { name: 'Traditional library' })).toBeChecked();
    await group(page, 'Light').getByRole('radio', { name: 'None' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.getByRole('slider', { name: 'Strength' }).focus();
    await page.keyboard.press('End');
    await expect(page.getByRole('slider', { name: 'Strength' })).toHaveAttribute('aria-valuetext', '100%');

    const presets = group(page, 'My presets');
    await presets.getByLabel('Name for the current mix').fill('Wet library');
    // A restart of the app waits for a name that is not saved.
    const unsaved = page.locator('[data-unsaved="true"]');
    await expect(unsaved).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(unsaved).toHaveCount(0);
    await expect(presets.getByText('“Wet library” was saved.')).toBeVisible();
    await expect(presets.getByRole('button', { name: 'Wet library', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await presets.getByRole('button', { name: 'Rename Wet library' }).click();
    await expect(presets.getByLabel('New name for Wet library')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(presets.getByRole('button', { name: 'Rename Wet library' })).toBeFocused();
    await page.keyboard.press('Enter');
    await presets.getByLabel('New name for Wet library').fill('Storm');
    await expect(unsaved).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(presets.getByRole('button', { name: 'Rename Storm' })).toBeFocused();

    await page.getByRole('button', { name: 'Reset scene and sound' }).click();
    await expect(page.locator('.scene-backdrop')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.scene-backdrop')).toHaveCount(0);
    await presets.getByRole('button', { name: 'Storm', exact: true }).click();
    await expect(group(page, 'Picture').getByRole('radio', { name: 'Traditional library' })).toBeChecked();
    await expect(group(page, 'Light').getByRole('radio', { name: 'Candle' })).toBeChecked();
    // A preset with a sound does not make one.
    await expect(saidIn(group(page, 'Sound'))).toHaveText('Off. It starts only when you press Play.');
    await presets.getByRole('button', { name: 'Delete Storm' }).click();
    await expect(presets.getByRole('listitem')).toHaveCount(0);
    await expect(presets.getByLabel('Name for the current mix')).toBeFocused();
  });

  for (const [name, options] of Object.entries({
    light: { colorScheme: 'light' }, dark: { colorScheme: 'dark' }, forced: { colorScheme: 'dark', forcedColors: 'active' },
  } as const)) {
    test(`fits 360 pixels in ${name} colours, with a name and a visible focus for each control`, async ({ page }) => {
      await page.emulateMedia(options);
      await page.setViewportSize({ width: 360, height: 740 });
      await open(page, name === 'light' ? 'panel' : 'panel&dark');
      await set(page, {
        mix: { ...mix, picture: 'rain', tint: 'candle' },
        presets: [{ id: 'a', name: 'A very long name for a preset of 40 signs', mix }],
      });
      const panel = page.locator('.demo-panel');
      expect(await panel.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
      const small = await panel.locator('button, .scene-panel label').evaluateAll((elements) => elements
        .filter((element) => element.getBoundingClientRect().height < 24).map((element) => element.textContent));
      expect(small).toEqual([]);
      if (name === 'forced') {
        await expect(page.locator('.scene-backdrop')).toBeHidden();
        await expect(page.getByText('so the picture is not shown')).toBeVisible();
      }
      // Walks through the panel like a keyboard user.
      const count = await panel.locator('button:enabled, input:not([type=radio], :disabled)').count() + 3;
      await panel.locator('button').first().focus();
      for (let step = 0; step < count; step += 1) {
        const focused = page.locator('*:focus');
        await expect(focused).toHaveAccessibleName(/\S/);
        const ring = await focused.evaluate((element) => {
          const shown = element.matches('.scene-pictures input, .scene-lights input, .scene-add input') ? element.closest('label')! : element;
          const { outlineStyle, outlineWidth } = getComputedStyle(shown);
          return { isInside: Boolean(element.closest('.demo-panel')), isVisible: outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2 };
        });
        if (step > 0) expect(ring, await focused.evaluate((element) => element.outerHTML)).toEqual({ isInside: true, isVisible: true });
        await page.keyboard.press('Tab');
      }
    });
  }
});
