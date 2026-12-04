import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export async function servePodcastVideoFixture(route, filename) {
  const bytes = await readFile(filename);
  const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? '');
  const headers = { 'accept-ranges': 'bytes' };
  if (!range) return route.fulfill({ contentType: 'video/webm', headers, body: bytes });
  const start = Number(range[1]);
  const end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
  return route.fulfill({
    status: 206,
    contentType: 'video/webm',
    headers: { ...headers, 'content-range': `bytes ${start}-${end}/${bytes.length}` },
    body: bytes.subarray(start, end + 1),
  });
}

export async function assertMyAgapayPodcastVideo(teachingPage, episodeUrl) {
  const videoSwitch = teachingPage.getByRole('switch', { name: 'Video' });
  const videoPane = teachingPage.locator('#koinoniaPodcastVideoPane');
  const artwork = teachingPage.locator('#koinoniaPodcastFullImage');
  assert.equal(await videoSwitch.isVisible(), false);
  const openFullEpisode = (id) => teachingPage.goto(episodeUrl.replace('episode-one', id) + '&player=full');
  await openFullEpisode('episode-two');
  await teachingPage.waitForFunction(() => navigator.mediaSession.metadata?.title === 'Second episode');
  await videoSwitch.click();
  assert.equal(await videoSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(await artwork.isVisible(), false);
  const video = videoPane.locator('video');
  const audio = teachingPage.locator('#koinoniaPodcastAudio');
  assert.equal(await video.getAttribute('src'), 'https://media.test/two.webm');
  assert.equal(await audio.evaluate((element) => element.paused), true);
  const castButton = videoPane.locator('[data-podcast-video-cast]');
  assert.equal(await castButton.isVisible(), false);
  await teachingPage.evaluate(() => window.teachingFixture.cast.setAvailability(true));
  await videoPane.getByRole('button', { name: 'Cast video' }).click();
  await videoPane.getByRole('button', { name: 'Manage video casting' }).waitFor();
  assert.equal(await teachingPage.evaluate(() => window.teachingFixture.cast.prompts), 1);
  const fullPlayer = teachingPage.locator('#koinoniaPodcastFullPlayer');
  const play = fullPlayer.locator('#koinoniaPodcastFullPlayToggle');
  const timeline = fullPlayer.getByRole('slider', { name: 'Episode progress' });
  const skipBack = fullPlayer.getByRole('button', { name: 'Skip back 15 seconds' });
  const skipForward = fullPlayer.getByRole('button', { name: 'Skip forward 30 seconds' });
  for (const [role, name] of [
    ['slider', 'Episode progress'],
    ['button', 'Skip back 15 seconds'],
    ['button', 'Skip forward 30 seconds'],
    ['combobox', 'Playback speed'],
    ['combobox', 'Sleep timer'],
    ['button', 'Share episode'],
    ['button', 'Episode notes'],
  ]) {
    assert.ok(
      await fullPlayer.getByRole(role, { name, exact: true }).isVisible(),
      `${name} stays visible in Video mode`
    );
  }
  const hasPlaybackState = (paused) =>
    teachingPage.waitForFunction(
      (expected) => document.querySelector('#koinoniaPodcastVideoPane video').paused === expected,
      paused
    );
  const audioPosition = await audio.evaluate((element) => element.currentTime);
  await teachingPage.waitForFunction(() => {
    const media = document.querySelector('#koinoniaPodcastVideoPane video');
    return media.duration > 1 && media.seekable.length > 0;
  });
  if (await video.evaluate((element) => element.paused)) await play.click();
  await hasPlaybackState(false);
  const positionBeforeMinimizing = await video.evaluate((element) => element.currentTime);
  await fullPlayer.getByRole('button', { name: 'Close full-screen player' }).click();
  assert.equal(await fullPlayer.isVisible(), false);
  const miniPlay = teachingPage.locator('#koinoniaPodcastPlayToggle');
  assert.equal(await miniPlay.getAttribute('aria-label'), 'Pause');
  await teachingPage.waitForFunction(
    (position) => document.querySelector('#koinoniaPodcastVideoPane video').currentTime > position + 0.25,
    positionBeforeMinimizing
  );
  await miniPlay.click();
  await hasPlaybackState(true);
  const minimizedPosition = await video.evaluate((element) => element.currentTime);
  await teachingPage.getByRole('button', { name: 'Open Now Playing' }).click();
  assert.equal(await videoSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(await video.evaluate((element) => element.currentTime), minimizedPosition);
  await play.click();
  await hasPlaybackState(false);
  await play.click();
  await hasPlaybackState(true);
  const seekToMiddle = async () => {
    await timeline.evaluate((slider) => {
      slider.value = '500';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await teachingPage.waitForFunction(() => {
      const media = document.querySelector('#koinoniaPodcastVideoPane video');
      return !media.seeking && Math.abs(media.currentTime - media.duration / 2) < 0.1;
    });
  };
  await seekToMiddle();
  await skipBack.click();
  await teachingPage.waitForFunction(() => {
    const media = document.querySelector('#koinoniaPodcastVideoPane video');
    return Math.abs(media.currentTime - Math.max(0, media.duration / 2 - 15)) < 0.1;
  });
  await skipForward.click();
  await teachingPage.waitForFunction(() => {
    const media = document.querySelector('#koinoniaPodcastVideoPane video');
    return Math.abs(media.currentTime - Math.min(media.duration, Math.max(0, media.duration / 2 - 15) + 30)) < 0.1;
  });
  await fullPlayer.getByRole('combobox', { name: 'Playback speed' }).selectOption('1.5');
  assert.equal(await video.evaluate((element) => element.playbackRate), 1.5);
  await fullPlayer.getByRole('combobox', { name: 'Playback speed' }).selectOption('1.25');
  assert.equal(await audio.evaluate((element) => element.currentTime), audioPosition);
  await seekToMiddle();
  const savedVideoPosition = await video.evaluate((element) => element.currentTime);
  assert.equal(await videoSwitch.getAttribute('aria-checked'), 'true');
  await teachingPage.evaluate(async () => {
    await window.loadKoinoniaPodcastLatest();
    window.teachingFixture.blockNextAudioPlay = true;
    await window.playKoinoniaPodcastLatestEpisode(0);
  });
  await fullPlayer.getByRole('heading', { name: '<Episode>' }).waitFor();
  assert.equal(await videoSwitch.isVisible(), false);
  assert.equal(await video.getAttribute('src'), null);
  assert.deepEqual(await teachingPage.evaluate(() => window.teachingFixture.cast.cancelled), [1]);
  assert.equal(await fullPlayer.locator('[data-podcast-playback-notice]').isVisible(), false);
  assert.equal(await play.getAttribute('aria-label'), 'Play');

  await openFullEpisode('episode-two');
  await videoSwitch.click();
  await teachingPage.waitForFunction(
    (position) => Math.abs(document.querySelector('#koinoniaPodcastVideoPane video').currentTime - position) < 0.5,
    savedVideoPosition,
    { timeout: 2500 }
  );
  await videoSwitch.click();
  const upNext = fullPlayer.locator('#podcastUpNext');
  const sleep = fullPlayer.getByRole('combobox', { name: 'Sleep timer' });
  const originalViewport = teachingPage.viewportSize();
  for (const viewport of [
    { width: 393, height: 873 },
    { width: 375, height: 667 },
    { width: 1280, height: 900 },
  ]) {
    await teachingPage.setViewportSize(viewport);
    const audioQueueBox = await upNext.boundingBox();
    const cover = await artwork.boundingBox();
    await videoSwitch.click();
    const [videoQueueBox, screen, back, forward, playBox, sleepBox] = await Promise.all([
      upNext.boundingBox(),
      videoPane.locator('.podcast-video-screen').boundingBox(),
      skipBack.boundingBox(),
      skipForward.boundingBox(),
      play.boundingBox(),
      sleep.boundingBox(),
    ]);
    assert.deepEqual(videoQueueBox, audioQueueBox, 'Up Next stays in place when switching to Video');
    assert.ok(Math.abs(cover.width - cover.height) < 1 && screen.width > cover.width);
    assert.ok(Math.abs(screen.width / screen.height - 16 / 9) < 0.01);
    assert.deepEqual([back.width, back.height, forward.width, forward.height], [65, 65, 65, 65]);
    assert.ok(playBox.y + playBox.height <= sleepBox.y, 'Play and Sleep do not overlap');
    await videoSwitch.click();
    assert.deepEqual(await upNext.boundingBox(), audioQueueBox, 'Up Next stays in place when switching to Audio');
  }
  await teachingPage.setViewportSize(originalViewport);

  for (const [episode, element, src] of [
    ['episode-three', 'video', 'https://media.test/three.mp4'],
    ['episode-four', 'iframe', 'https://www.youtube-nocookie.com/embed/Abcdef12345?autoplay=1&rel=0&playsinline=1'],
    ['episode-five', 'video', 'https://feed.test/five.webm'],
  ]) {
    await openFullEpisode(episode);
    await videoSwitch.click();
    assert.equal(await videoPane.locator(element).getAttribute('src'), src);
    if (element === 'iframe') assert.equal(await castButton.isVisible(), false);
    await videoSwitch.click();
    assert.equal(await videoPane.locator(element).getAttribute('src'), null);
  }
}

export async function assertMyAgapayPodcastResume(teachingPage, episodeUrl) {
  await teachingPage.setViewportSize({ width: 393, height: 873 });
  await teachingPage.goto(episodeUrl);
  const audio = teachingPage.locator('#koinoniaPodcastAudio');
  await teachingPage.waitForFunction(() => !document.getElementById('koinoniaPodcastAudio').paused);
  const localPosition = () => {
    const key = 'agapay:podcast-progress:v1:audio:listener@example.test';
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
    return saved.find((item) => item.episodeKey === 'episode-one')?.positionSeconds;
  };
  await teachingPage.evaluate(() => window.teachingFixture.advanceAudio(121));
  await teachingPage.waitForFunction(() => performance.now() >= 2000);
  await teachingPage.evaluate(() => window.teachingFixture.advanceAudio(121, 'timeupdate'));
  assert.equal(await teachingPage.evaluate(localPosition), 121);
  await teachingPage.evaluate(() => {
    window.teachingFixture.advanceAudio(124);
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
  });
  assert.equal(await teachingPage.evaluate(localPosition), 124);
  await teachingPage.reload();
  await teachingPage.waitForFunction(() => !document.getElementById('koinoniaPodcastAudio').paused);
  assert.equal(await audio.evaluate((element) => element.currentTime), 124);
}
