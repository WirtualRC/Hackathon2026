import { create } from 'zustand';
import { queryClient } from '../app/queryClient';
import type { WsMessage } from '../api/wsTypes';
import { exposeDev } from '../lib/devGlobals';
import { SimClockEstimator } from '../lib/simClock';
import {
  applyAccess,
  applyCheckpoint,
  applyIncident,
  applySnapshot,
  applyTick,
  createLiveData,
  type LiveData,
} from './liveState';
import type { PresenceWorld } from './presence';
import { floorKey, useSceneStore } from './scene';

export type ConnectionStatus = 'connecting' | 'open' | 'closed';

interface LiveStore {
  /** Mutated in place; watch `version` to react to changes. */
  data: LiveData;
  version: number;
  connection: ConnectionStatus;
  clock: SimClockEstimator;
  /** True after the first snapshot. */
  ready: boolean;
  setConnection: (status: ConnectionStatus) => void;
  handleMessage: (msg: WsMessage) => void;
}

/** Presence lookups backed by the scene store (always the latest config). */
export const scenePresenceWorld: PresenceWorld = {
  readerRole: (id) => useSceneStore.getState().readerRoles.get(id),
  corridorOf: (b, f) => useSceneStore.getState().corridorByBuildingFloor.get(floorKey(b, f)),
  roomFloor: (r) => useSceneStore.getState().roomsById.get(r)?.floor,
};

export const useLiveStore = create<LiveStore>()((set, get) => ({
  data: createLiveData(),
  version: 0,
  connection: 'closed',
  clock: new SimClockEstimator(),
  ready: false,
  setConnection: (connection) => set({ connection }),
  handleMessage: (msg) => {
    const { data, clock } = get();
    switch (msg.type) {
      case 'snapshot':
        applySnapshot(data, msg);
        clock.reset(msg.ts);
        set((s) => ({ version: s.version + 1, ready: true }));
        return;
      case 'tick':
        applyTick(data, msg);
        clock.observe(msg.ts);
        break;
      case 'access':
        applyAccess(data, msg.event, scenePresenceWorld);
        break;
      case 'checkpoint':
        applyCheckpoint(data, msg.event);
        break;
      case 'incident':
        applyIncident(data, msg.action, msg.incident);
        break;
      case 'config_changed':
        useSceneStore.getState().invalidate();
        void queryClient.invalidateQueries({ queryKey: ['admin'] });
        return;
    }
    set((s) => ({ version: s.version + 1 }));
  },
}));

exposeDev('__live', useLiveStore);
