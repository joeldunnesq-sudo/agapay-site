import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const theoFeed = 'https://feeds.megaphone.fm/thispastweekend';
const theoChannel = 'UC5AQEUAwCh1sGDvkQtkDWUQ';
const linkedChannel = 'UC' + 'z'.repeat(22);
const symbolicWorldFeed = 'https://anchor.fm/s/114dd2538/podcast/rss';

export function myAgapayPodcastRss(feed, longPodcastTitle) {
  if (feed === symbolicWorldFeed)
    return `<rss><channel><title>The Symbolic World</title>
      <item><guid>symbolic-501</guid><title>501 - Paul Lloyd Robson</title><pubDate>2026-12-02</pubDate><enclosure url="https://media.test/symbolic-501.mp3" type="audio/mpeg"/>
      <description><![CDATA[<p>Related talk: https://youtu.be/unrelated01</p><p>YouTube version: <a href="https://youtu.be/WFH0d6tQpqM">https://youtu.be/WFH0d6tQpqM</a></p>]]></description></item>
    </channel></rss>`;
  if (feed === theoFeed)
    return `<rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>This Past Weekend w/ Theo Von</title>
      <item><guid>theo-696</guid><title>#696 - Katt Williams</title><itunes:episode>696</itunes:episode><pubDate>2026-11-17</pubDate><enclosure url="https://media.test/theo-696.mp3" type="audio/mpeg"/></item>
      <item><guid>theo-697</guid><title>#697 - Young Amish Male Returns</title><itunes:episode>697</itunes:episode><pubDate>2026-11-24</pubDate><enclosure url="https://media.test/theo-697.mp3" type="audio/mpeg"/></item>
    </channel></rss>`;
  if (feed === 'https://www.youtube.com/feeds/videos.xml?channel_id=' + theoChannel) {
    return youtubeFixture([
      ['clipOnly123', theoChannel, 'Katt Williams: The Best Moments #696', '2026-11-17'],
      ['wrongNum123', theoChannel, 'Katt Williams | This Past Weekend w/ Theo Von #695', '2026-11-17'],
      ['wrongChn123', linkedChannel, 'Katt Williams | This Past Weekend w/ Theo Von #696', '2026-11-17'],
      ['el_oC5zPJO0', theoChannel, 'Katt Williams | This Past Weekend w/ Theo Von #696', '2026-11-17'],
      ['ambiguousA1', theoChannel, 'Young Amish Male Returns | This Past Weekend w/ Theo Von #697', '2026-11-24'],
      ['ambiguousB1', theoChannel, 'Young Amish Male Returns | This Past Weekend w/ Theo Von #697', '2026-11-24'],
    ]);
  }
  if (feed === 'https://www.youtube.com/feeds/videos.xml?channel_id=' + linkedChannel)
    return youtubeFixture([['linkedVid01', linkedChannel, 'Episode | Fixture Podcast', '2026-10-16']]);

  return `<rss xmlns:pod="https://podcastindex.org/namespace/1.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Fixture Podcast</title>
  <item><guid>episode-one</guid><title>&lt;Episode&gt;</title><pubDate>2026-10-16</pubDate><duration>300</duration><description>Fixture description. Related talk: https://youtu.be/unrelated01</description><enclosure url="https://media.test/one.mp3" /></item>
  <item><guid>episode-two</guid><title>Second episode</title><pubDate>2026-10-15</pubDate><enclosure url="https://media.test/two.mp3" />
    <pod:alternateEnclosure type="video/webm"><pod:source uri="javascript:invalid"/><pod:source uri="https://media.test/two.webm"/></pod:alternateEnclosure></item>
  <item><guid>episode-three</guid><title>Third episode</title><pubDate>2026-10-14</pubDate><enclosure url="https://media.test/three.mp4" type="video/mp4" /></item>
  <item><guid>episode-four</guid><title>Fourth episode</title><pubDate>2026-10-13</pubDate><enclosure url="https://media.test/four.mp3" /><link>https://youtu.be/Abcdef12345</link></item>
  <item><guid>episode-five</guid><title>Fifth episode</title><pubDate>2026-10-12</pubDate><enclosure url="https://media.test/five.mp3" /><media:group><media:content medium="video" url="/five.webm" /></media:group></item>
  <item><guid>episode-six</guid><title>Sixth episode</title><pubDate>2026-10-11</pubDate><enclosure url="https://media.test/six.mp3" /></item>
  <item><guid>episode-mislabeled-mp4</guid><title>Mislabeled video episode</title><pubDate>2026-10-09</pubDate><enclosure url="https://media.test/ancient-faith.MP4?delivery=1" type="audio/mpeg" /></item>
  <item><guid>episode-audio-mp4</guid><title>MPEG-4 audio episode</title><pubDate>2026-10-08</pubDate><enclosure url="https://media.test/audio.mp4" type="audio/mp4" /></item>
  <item><guid>episode-long</guid><title>${longPodcastTitle}</title><pubDate>2026-10-10</pubDate><enclosure url="https://media.test/long.mp3" /></item>
  </channel></rss>`;
}

function youtubeFixture(videos) {
  const entries = videos.map(
    ([id, channel, title, date]) =>
      `<entry><yt:videoId>${id}</yt:videoId><yt:channelId>${channel}</yt:channelId><title>${title}</title><published>${date}</published></entry>`
  );
  return `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">${entries.join('')}</feed>`;
}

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
    ['episode-mislabeled-mp4', 'video', 'https://media.test/ancient-faith.MP4?delivery=1'],
  ]) {
    await openFullEpisode(episode);
    await videoSwitch.click();
    assert.equal(await videoPane.locator(element).getAttribute('src'), src);
    if (element === 'iframe') assert.equal(await castButton.isVisible(), false);
    await videoSwitch.click();
    assert.equal(await videoPane.locator(element).getAttribute('src'), null);
  }
  await openFullEpisode('episode-audio-mp4');
  await fullPlayer.getByRole('heading', { name: 'MPEG-4 audio episode' }).waitFor();
  assert.equal(await videoSwitch.isVisible(), false);
  await assertPodcastYoutubeMatching(teachingPage, episodeUrl);
}

async function assertPodcastYoutubeMatching(page, episodeUrl) {
  const fullPlayer = page.locator('#koinoniaPodcastFullPlayer');
  const videoSwitch = fullPlayer.getByRole('switch', { name: 'Video' });
  const frame = fullPlayer.locator('.podcast-video-screen iframe');
  const theosEpisode = new URL(episodeUrl);
  theosEpisode.searchParams.set('feed', theoFeed);
  theosEpisode.searchParams.set('episode', 'theo-696');
  theosEpisode.searchParams.set('player', 'full');
  const originalViewport = page.viewportSize();
  for (const viewport of [
    { width: 393, height: 873 },
    { width: 1280, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(theosEpisode.href);
    await videoSwitch.click();
    assert.equal(
      await frame.getAttribute('src'),
      'https://www.youtube-nocookie.com/embed/el_oC5zPJO0?autoplay=1&rel=0&playsinline=1'
    );
  }
  await page.setViewportSize(originalViewport);
  theosEpisode.searchParams.set('episode', 'theo-697');
  const lookup = page.waitForResponse((response) =>
    new URL(response.url()).searchParams.get('url')?.endsWith('channel_id=' + theoChannel)
  );
  await page.goto(theosEpisode.href);
  await lookup;
  await fullPlayer.getByRole('heading', { name: '#697 - Young Amish Male Returns' }).waitFor();
  assert.equal(await videoSwitch.isVisible(), false, 'ambiguous matches stay audio-only');

  const symbolicEpisode = new URL(episodeUrl);
  symbolicEpisode.searchParams.set('feed', symbolicWorldFeed);
  symbolicEpisode.searchParams.set('episode', 'symbolic-501');
  symbolicEpisode.searchParams.set('player', 'full');
  await page.goto(symbolicEpisode.href);
  await videoSwitch.click();
  assert.match(await frame.getAttribute('src'), /\/embed\/WFH0d6tQpqM\?/);

  await page.goto(episodeUrl + '&player=full');
  await fullPlayer.getByRole('button', { name: 'More episode actions' }).click();
  await fullPlayer.getByRole('menuitem', { name: /YouTube channel/ }).click();
  const dialog = page.getByRole('dialog', { name: 'YouTube channel' });
  await dialog
    .getByRole('textbox', { name: 'Official YouTube channel URL' })
    .fill('https://www.youtube.com/channel/' + linkedChannel);
  await dialog.getByRole('button', { name: 'Save channel' }).click();
  await videoSwitch.waitFor();
  await page.reload();
  await videoSwitch.click();
  assert.match(await frame.getAttribute('src'), /\/embed\/linkedVid01\?/);
  await page.evaluate((url) => {
    const feed = new URL(url).searchParams.get('feed');
    localStorage.removeItem('agapay:podcast-youtube-channel:v1:listener@example.test:' + feed);
  }, episodeUrl);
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
