import {
  ArrowDown, ArrowLeft, Clock, ExternalLink, Eye, House, Info, MessageSquareText, MousePointerClick, Pause, Play, RefreshCw,
  Shuffle, SkipForward, Smartphone, Square, ThumbsUp, createElement,
} from 'lucide';

const ICONS = {
  'arrow-down': ArrowDown, 'arrow-left': ArrowLeft, clock: Clock, 'external-link': ExternalLink, eye: Eye, house: House,
  info: Info, 'message-square-text': MessageSquareText, 'mouse-pointer-click': MousePointerClick, pause: Pause, play: Play, 'refresh-cw': RefreshCw,
  shuffle: Shuffle, 'skip-forward': SkipForward, smartphone: Smartphone, square: Square, 'thumbs-up': ThumbsUp,
};
export type IconName = keyof typeof ICONS;

export function setIcon(host: Element, name: IconName): void {
  host.replaceChildren(createElement(ICONS[name], { 'aria-hidden': 'true' }));
}

/** Fills every element that names an icon in its data-icon attribute. */
export function fillIcons(): void {
  for (const host of document.querySelectorAll<HTMLElement>('[data-icon]')) setIcon(host, host.dataset.icon as IconName);
}
