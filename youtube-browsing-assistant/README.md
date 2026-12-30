# YouTube Browsing Assistant

A small Chrome extension that scrolls YouTube for you, with a session timer and full manual control. Everything is in one popup. There is no server, account or tracking.

## Install

You need [Node.js](https://nodejs.org) 22.18 or newer to build it. If the `dist` folder is already there, skip to step 2.

1. In this folder, run:
   ```
   npm install
   npm run build
   ```
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `dist` folder inside this project.
5. Pin **YouTube Browsing Assistant** from the puzzle-piece menu so its button stays visible.

After you rebuild, click the reload arrow on the extension's card and refresh any open YouTube tab.

## Use

1. Open the YouTube homepage or search for something.
2. Click the extension, adjust **Settings**, and press **Start**. If you are not on YouTube, Start opens it in a new tab.
3. You can close the popup. The session keeps running in that tab until you press **Stop**, close the tab, or time runs out.

| Control | What it does |
| --- | --- |
| Start, Pause, Resume, Stop | Runs the session. Time spent paused does not count. Stop takes effect at once, even in the middle of a scroll. |
| Back, Home, Shorts | Moves around YouTube. With a session running, **Shorts** keeps watching one Short after another. |
| Play, Skip | Plays or pauses the video, or goes to the next video or Short. |
| Like | Asks you to confirm, then likes the open video. |
| Comments | Scrolls through the open video's comments while you read, using your scrolling settings. You start it for each video. Press it again, scroll yourself, or press Stop to end it. It never likes, replies or posts. |
| On screen | Lists the videos visible in the tab. Click one to open it, or let **Open a random one** choose. |
| Activity | Shows what the extension has done in this session. |

Scrolling waits while the YouTube tab is in the background, and continues when you return to it.

## Randomness

| What varies | How it is chosen |
| --- | --- |
| Mood | The scrolling skims, browses or looks closely for a few moves, then changes. Skimming is long and fast with short rests. Looking closely is short and slow with long rests. |
| Decisions | Now and then it goes back up for a second look, stays much longer in one place, or corrects a scroll that went slightly too far. |
| Motion | Each scroll is a series of flicks that start fast and die away. |
| Scroll distance and speed | A bell curve (Box-Muller) around your setting, adjusted by the mood. |
| Rests | Mostly a little shorter than your setting, sometimes much longer. |
| Watch length of videos | Always between **Shortest watch** and **Longest watch**. About 3 in 10 videos lose interest early, half are watched for a while, and 2 in 10 run close to the longest. Only real playback counts, not ads or pauses. |
| Watch length of Shorts | Varies the same way, from a quarter of the Shorts **Longest watch** up to all of it, which is 20 seconds at most. A short one may play twice within that time. |
| Quick skips | Each Short has the chance you set of being left after about 2 seconds. |
| Like prompts | Each video has the chance you set of asking "Like this video?" at a random moment. |

**Randomness** controls all the scrolling behaviour. At 0% every scroll is the same, and from 50% every decision has its full odds.

A like prompt puts a **?** on the extension's button. Open the popup to answer it. The extension never likes a video without your confirmation, and the question disappears when the video changes.

An ad between Shorts is scrolled past after about a second. Ads before a regular video are left to play.

When the watch length is reached, a Short moves to the next Short and a video returns to the feed. Turn off **Move on after watching** to stay on the video. It also waits while you are reading comments. While scrolling the feed, the extension does not open videos by itself.

## Privacy and permissions

| Permission | Why |
| --- | --- |
| `storage` | Saves your settings. The session and activity log are kept in memory and cleared when Chrome closes. |
| `alarms` | Ends the session on time even if the tab is frozen. |
| Access to `www.youtube.com` | Scrolls and controls YouTube pages. No other site is touched. |

It does not read cookies, passwords or account details, and sends nothing anywhere.

## Development

```
npm run typecheck
npm test
```

Browser tests need Chromium or Chrome for Testing, because regular Chrome ignores command-line extensions. Set `CHROMIUM_PATH` to its program file (and `TEST_TEMP` to a folder on another drive if yours is full), build, then run each suite: `node tests/e2e.mjs feed`, `video`, `comments`, `live` or `shorts`. The first three use a local stand-in for YouTube. `live` and `shorts` open the real site, signed out.

| Path | Contents |
| --- | --- |
| `src/core` | Settings, session timing, randomness, scrolling decisions (`pace.ts`) and address parsing. No browser access, so it is unit tested. |
| `src/background` | Owns the session. |
| `src/content` | Scrolls and watches. `youtube-dom.ts` is the only file that knows YouTube's page structure, so fix it there if YouTube changes. |
| `src/popup` | The interface. |
