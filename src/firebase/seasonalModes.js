import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { db } from './services'

export const SEASONAL_MODES = Object.freeze(['normal', 'monsoon', 'heatwave'])

export const DEFAULT_SEASONAL_CONFIGS = Object.freeze({
  normal: {
    mode: 'normal',
    slaMultiplier: 1.0,
    priorityCategories: [],
    bannerMessage: '',
  },
  monsoon: {
    mode: 'monsoon',
    slaMultiplier: 0.5,
    priorityCategories: ['Water Leakage', 'Potholes & Road Damage', 'Streetlight Issues'],
    bannerMessage:
      'Monsoon Flood Watch Active: Waterlogging, drainage, and electrical hazards are auto-elevated to Urgent.',
  },
  heatwave: {
    mode: 'heatwave',
    slaMultiplier: 0.65,
    priorityCategories: ['Water Leakage', 'Streetlight Issues'],
    bannerMessage:
      'Heatwave Advisory Active: Water supply and power outage reports are prioritized with accelerated SLAs.',
  },
})

export async function getActiveSeasonalMode(customDb = db) {
  const snap = await getDoc(doc(customDb, 'seasonalModes', 'active'))
  return snap.exists() ? snap.data() : DEFAULT_SEASONAL_CONFIGS.normal
}

export function subscribeActiveSeasonalMode(onData, onError, customDb = db) {
  return onSnapshot(
    doc(customDb, 'seasonalModes', 'active'),
    (snap) => {
      onData(snap.exists() ? snap.data() : DEFAULT_SEASONAL_CONFIGS.normal)
    },
    onError
  )
}

export async function saveActiveSeasonalMode(
  { mode = 'normal', slaMultiplier, priorityCategories = [], bannerMessage = '', actorUid = null },
  customDb = db
) {
  const safeMode = SEASONAL_MODES.includes(mode) ? mode : 'normal'
  const defaults = DEFAULT_SEASONAL_CONFIGS[safeMode]
  const safeMultiplier = Math.min(
    2.0,
    Math.max(0.25, Number(slaMultiplier ?? defaults.slaMultiplier) || 1.0)
  )

  const payload = {
    mode: safeMode,
    slaMultiplier: safeMultiplier,
    priorityCategories: Array.isArray(priorityCategories)
      ? priorityCategories.map((c) => String(c).trim()).filter(Boolean)
      : defaults.priorityCategories,
    bannerMessage: String(bannerMessage ?? defaults.bannerMessage).trim(),
    updatedBy: actorUid || null,
    updatedAt: serverTimestamp(),
  }

  await setDoc(doc(customDb, 'seasonalModes', 'active'), payload, { merge: true })
  return payload
}
