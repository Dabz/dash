import { useEffect, useState } from "react";
import { getSession, listAccounts } from "../lib/api";
import type { AccountConnection, SessionResponse } from "../types";

export function usePrimaryAccount() {
  const [session, setSession] = useState<SessionResponse>();
  const [account, setAccount] = useState<AccountConnection>();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    getSession()
      .then(async (sessionData) => {
        if (!active) return;
        setSession(sessionData);
        if (!sessionData.authenticated) return;
        const accounts = await listAccounts();
        if (active) setAccount(accounts.accounts[0]);
      })
      .catch(() => active && setSession({ authenticated: false }))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  return { session, account, loading };
}
