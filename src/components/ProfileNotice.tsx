import {
  getProfileNoticeKey,
  useDiagnosticsStore
} from '@/features/diagnostics/runtimeDiagnostics';
import { useUiText } from '@/hooks/useUiText';

import { DismissibleNotice } from './DismissibleNotice';

const DISMISSED_KEY = 'fm-evaluator-profile-notice-dismissed';

/** Says what a reduced runtime profile limits, until it is dismissed for the session. */
export function ProfileNotice() {
  const t = useUiText();
  const report = useDiagnosticsStore((state) => state.profileReport);
  const noticeKey = report ? getProfileNoticeKey(report) : null;

  return (
    <DismissibleNotice id="profile-notice" storageKey={DISMISSED_KEY}>
      {noticeKey === null ? null : t(noticeKey)}
    </DismissibleNotice>
  );
}
