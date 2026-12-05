import type { IncidentRecord } from '../types/lemontea';

export interface LiveSyncPacket {
  type: 'incident_upsert' | 'demo_reset';
  incident?: IncidentRecord;
  progress?: number; // 0..1 route progress
}

const CHANNEL_NAME = 'lemontea_live_sync_v2';

export function emitLiveSync(packet: LiveSyncPacket) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(CHANNEL_NAME);
      bc.postMessage(packet);
      bc.close();
    }
  } catch {
    // ignore unsupported environments
  }
}

export function subscribeLiveSync(handler: (packet: LiveSyncPacket) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const bc = new BroadcastChannel(CHANNEL_NAME);
  const listener = (ev: MessageEvent<LiveSyncPacket>) => {
    if (ev.data && ev.data.type) {
      handler(ev.data);
    }
  };
  bc.addEventListener('message', listener);
  return () => {
    bc.removeEventListener('message', listener);
    bc.close();
  };
}
