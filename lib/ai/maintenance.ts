/**
 * Temporary kill switch for every AI feature. While true, no AI request
 * is ever made: the central entry points in lib/ai/providers.ts refuse to
 * run, and each UI surface (Quick Actions, the selection toolbar, the AI
 * panel, Canvas AI) shows AI_MAINTENANCE_MESSAGE instead of starting one.
 *
 * Nothing AI-related was removed — providers, prompts, settings, the key
 * vault and every button are all still in place. Flip this to `false` to
 * turn it all back on.
 */
export const AI_MAINTENANCE_MODE = true;
export const AI_MAINTENANCE_MESSAGE = "Under maintenance";
