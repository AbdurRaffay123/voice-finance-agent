import { router } from 'expo-router';
import type { DateRange } from '@/lib/dates';
import type { EntryType } from '@/types/parser';

/** A module function, so list rows never get a new callback. */
export const openEntry = (id: string): void => router.push({ pathname: '/entry/[id]', params: { id } });
export const addEntry = (type?: EntryType): void => router.push({ pathname: '/entry/new', params: type ? { type } : {} });
export const openSearch = (type?: EntryType, range?: DateRange): void => router.push({ pathname: '/search', params: { ...(type ? { type } : {}), ...(range ? { from: range.from, to: range.to } : {}) } });
