import { CONTENT_COMMANDS, type Command, type Reply } from '../core/messages.ts';
import { cleanText } from '../core/sanitize.ts';
import { YOUTUBE_HOME, isYouTubeUrl, parseVideoLink, searchUrl, videoUrl } from '../core/youtube.ts';
import { readState } from '../data/state.ts';
import * as library from './library.ts';
import { exclusive } from './runtime.ts';
import * as session from './session.ts';

/**
 * Service worker entry. Listeners are registered synchronously at the top level, as
 * Manifest V3 requires, so Chrome can wake the worker for any of them.
 */

void exclusive(session.recover);
void exclusive(library.syncDeadlineAlarm);

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});
// Registering this makes Chrome start the worker, and so recover(), when the browser opens.
chrome.runtime.onStartup.addListener(() => undefined);

chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === session.ALARM_BEAT) void exclusive(session.beat);
  if (name === session.ALARM_END) void exclusive(session.onEndAlarm);
  if (name === library.ALARM_DEADLINES) void exclusive(library.checkDeadlines);
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') void exclusive(() => session.onTabUpdated(tabId, info, tab));
});
chrome.tabs.onRemoved.addListener((tabId) => void exclusive(() => session.onTabRemoved(tabId)));

chrome.runtime.onMessage.addListener((command: Command, sender, respond: (reply: Reply<unknown>) => void) => {
  const fromPage = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false;
  const fromYouTube = !!sender.tab && isYouTubeUrl(sender.url);
  if (!fromPage && !(fromYouTube && CONTENT_COMMANDS.has(command?.type))) {
    respond({ ok: false, error: 'Not allowed.' });
    return false;
  }
  run(command, sender).then(
    (data) => respond({ ok: true, data }),
    (error: unknown) => respond({ ok: false, error: error instanceof Error ? error.message : 'Something went wrong. Try again.' }),
  );
  return true;
});

async function run(command: Command, sender: chrome.runtime.MessageSender): Promise<unknown> {
  // Network work happens outside the lock, so a slow lookup never holds up Pause or Stop.
  if (command.type === 'queue/addLink') {
    const video = await library.lookUpLink(command.payload.link);
    return exclusive(() => library.queueAddLooked(command.payload.profileId, video));
  }
  return exclusive(() => dispatch(command, sender));
}

async function dispatch(command: Command, sender: chrome.runtime.MessageSender): Promise<unknown> {
  // Only a YouTube tab counts as "the sending tab". The dashboard is also a tab.
  const tab = isYouTubeUrl(sender.url) ? sender.tab : undefined;
  const tabId = tab?.id ?? -1;

  switch (command.type) {
    case 'session/start': return session.start(command.payload);
    case 'session/pause': return session.pause();
    case 'session/resume': return session.resume(tab);
    case 'session/stop': return session.stop();
    case 'session/next': return session.step('next');
    case 'session/previous': return session.step('previous');
    case 'session/home': return session.goTo(YOUTUBE_HOME);
    case 'session/open': {
      const video = parseVideoLink(command.payload.videoId);
      if (!video) throw new Error('That is not a YouTube video.');
      return session.goTo(videoUrl(video.videoId, command.payload.kind));
    }
    case 'session/search': {
      const query = cleanText(command.payload.query);
      if (!query) throw new Error('Type something to search for.');
      const format = (await readState()).session?.config.format ?? 'mixed';
      return session.goTo(searchUrl(query, format));
    }
    case 'session/attach': return tab ? session.attach(tab) : undefined;

    case 'queue/add': return library.queueAdd(command.payload.profileId, command.payload.videos, command.payload.source);
    case 'queue/addLink': return undefined; // Handled in run().
    case 'queue/remove': return void (await library.queueRemove(command.payload.profileId, command.payload.videoId));
    case 'queue/move': return void (await library.queueMove(command.payload.profileId, command.payload.videoId, command.payload.offset));
    case 'queue/clearDone': return void (await library.queueClearDone(command.payload.profileId));

    case 'video/save': return library.saveVideo(command.payload.profileId, command.payload.video);
    case 'video/unsave': return library.unsaveVideo(command.payload.profileId, command.payload.videoId);
    case 'video/note': return library.noteVideo(command.payload.profileId, command.payload.videoId, command.payload.note);
    case 'video/markReviewed': return session.markCurrentReviewed();

    case 'profile/select': return library.selectProfile(command.payload.id);
    case 'profile/save': return library.saveProfile(command.payload);
    case 'profile/duplicate': return library.duplicateProfile(command.payload.id);
    case 'profile/delete': return library.deleteProfile(command.payload.id);

    case 'campaign/save': return library.saveCampaign(command.payload);
    case 'campaign/delete': return library.deleteCampaign(command.payload.id);

    case 'settings/update': return library.updateSettings(command.payload);
    case 'data/deleteAll': return library.deleteAllData();

    case 'page/hello': return { tabId };
    case 'view/enter': return session.enterView(command.payload, tabId);
    case 'view/progress': return session.progress(command.payload);
    case 'view/unavailable': return session.videoUnavailable(command.payload, tabId);
    case 'view/engaged': return session.engaged(command.payload.action, command.payload.videoId, tabId);
  }
}
