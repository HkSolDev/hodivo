import { useCallback, useEffect, useState } from 'react';
import { getAdWallet, type AdWallet } from './ad-wallet-client';

// `wallet` is undefined until it loads and null while the wallet is switched off.
export function useAdWallet() {
  const [wallet, setWallet] = useState<AdWallet | null>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(
    () =>
      getAdWallet()
        .then((loaded) => {
          setWallet(loaded);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => void reload(), [reload]);
  return { wallet, failed, reload };
}
