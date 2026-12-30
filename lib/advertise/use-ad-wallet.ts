import { useCallback, useEffect, useState } from 'react';
import { createWalletLoader, type AdWallet } from './ad-wallet-client';

// `wallet` is undefined until it loads and null while the wallet is switched off.
export function useAdWallet() {
  const [wallet, setWallet] = useState<AdWallet | null>();
  const [failed, setFailed] = useState(false);
  const [load] = useState(createWalletLoader);
  const reload = useCallback(async () => {
    const result = await load();
    if (!result) return;
    setFailed(result.failed);
    if (!result.failed) setWallet(result.wallet);
  }, [load]);
  useEffect(() => void reload(), [reload]);
  return { wallet, failed, reload };
}
