/**
 * Fixed, human-written replies used ONLY when the AI service is unavailable.
 * They are labelled in the UI as built-in tips, never presented as AI answers,
 * and contain no personal or schedule data (that always comes from the API).
 */
const MOTIVATION = [
  'You don’t need a perfect day, just the next 25 focused minutes. Start small and let momentum do the rest. 💪',
  'Progress counts more than perfection. Finish one small thing now and give yourself credit for it.',
  'You planned this day for a reason. Pick the next task, set a timer, and begin before you feel ready.',
  'Tired is okay. Take a 5-minute break, drink some water, then do just one more block. You’ve got this.',
];

const FOCUS = [
  'Try a 25-minute focus block: put your phone in another room, close extra tabs, and work on one task only. Take 5 minutes off when the timer ends.',
  'Write down the single next step for your current task (not the whole task). Do only that step, then the next one.',
  'Notice a distraction? Jot it on a “later” list instead of acting on it, then return to your task right away.',
];

export function builtinTip(kind: 'motivation' | 'focus', seed = Date.now()): string {
  const list = kind === 'motivation' ? MOTIVATION : FOCUS;
  return list[Math.abs(Math.floor(seed / 1000)) % list.length];
}
