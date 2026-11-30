import { Linking } from 'react-native';
import { errorLine } from '@/components/errorInfo';
import { showToast } from '@/store/toast';

/** The phone's own settings page of this app, for a permission the phone no longer asks about. */
export function openPhoneSettings(): void {
  Linking.openSettings().catch((e: unknown) => showToast({ tone: 'error', message: `The phone settings could not be opened. ${errorLine(e)}` }));
}
