// The browser build is only for checking screens, so it does not track.
export type Access = 'always' | 'open' | 'none';
export const access = async (): Promise<Access> => 'always', askAccess = access;
export const askNotifications = async () => true, saver = async () => false;
export const start = async (_?: number) => {}, setSaver = async (_: boolean) => {}, stop = async () => {}, nudge = async () => {};
export const here = async () => ({ lat: -37.8896, lng: 145.0574 });
