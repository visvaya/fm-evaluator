import { useUiText } from '@/hooks/useUiText';

import { DismissibleNotice } from './DismissibleNotice';

const DISMISSED_KEY = 'fm-evaluator-test-address-notice-dismissed';

/** True for the temporary workers.dev address, and not for a host that merely looks like it. */
export function isTestAddressHostname(hostname: string): boolean {
  return hostname.endsWith('.workers.dev');
}

interface TestAddressNoticeProps {
  hostname?: string;
}

/** Says that settings saved on the temporary address will not move to the permanent one. */
export function TestAddressNotice({ hostname = location.hostname }: TestAddressNoticeProps) {
  const t = useUiText();
  if (!isTestAddressHostname(hostname)) return null;

  return (
    <DismissibleNotice id="test-address-notice" storageKey={DISMISSED_KEY}>
      {t('test_address_notice')}
    </DismissibleNotice>
  );
}
