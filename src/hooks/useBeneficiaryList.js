import { useCallback, useEffect, useRef, useState } from 'react';
import { listBeneficiaries } from '../services/beneficiaryService';

/** Loads a page of beneficiaries; ignores responses that arrive out of order. */
export function useBeneficiaryList(params) {
  const [state, setState] = useState({ rows: [], total: 0, loading: true, error: null });
  const requestRef = useRef(0);
  const key = JSON.stringify(params);

  const load = useCallback(async () => {
    const id = ++requestRef.current;
    setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const { rows, total } = await listBeneficiaries(JSON.parse(key));
      if (id === requestRef.current) setState({ rows, total, loading: false, error: null });
    } catch (error) {
      if (id === requestRef.current) setState({ rows: [], total: 0, loading: false, error: error.message });
    }
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, reload: load };
}
