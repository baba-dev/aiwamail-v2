import { createContext, useContext, useEffect, useMemo } from "react";
import type { ProviderStateKind, SavedProviderStates } from "@/lib/domains/provider-state-types";
import type { DomainSetupSnapshot } from "@/lib/domains/setup-snapshot-types";

/** The saved setup that came with the DNS view; sections start from it while they refresh. */
export const SetupSnapshotContext = createContext<DomainSetupSnapshot | undefined>(undefined);

// The page retains its original DNS snapshot while closed. Keep refresh observations
// outside React props/context, keyed by that snapshot; a fresh server response replaces
// the key and naturally discards its old observations.
type Observations = { states: SavedProviderStates; resendConfigured?: boolean };
const observations = new WeakMap<DomainSetupSnapshot, Observations>();
function remembered(snapshot: DomainSetupSnapshot): Observations {
	let entry = observations.get(snapshot);
	if (!entry) {
		entry = { states: {} };
		observations.set(snapshot, entry);
	}
	return entry;
}
function readSnapshot(snapshot: DomainSetupSnapshot | undefined): DomainSetupSnapshot | undefined {
	if (!snapshot) return undefined;
	const entry = observations.get(snapshot);
	if (!entry) return snapshot;
	return {
		...snapshot,
		states: { ...snapshot.states, ...entry.states },
		resendKey: { ...snapshot.resendKey, configured: entry.resendConfigured ?? snapshot.resendKey.configured },
	};
}
function rememberState(snapshot: DomainSetupSnapshot, kind: ProviderStateKind, value: unknown) {
	remembered(snapshot).states[kind] = value;
}
function rememberResend(snapshot: DomainSetupSnapshot, configured: boolean) {
	remembered(snapshot).resendConfigured = configured;
}

export function useSetupSnapshot() {
	const snapshot = useContext(SetupSnapshotContext);
	return useMemo(() => readSnapshot(snapshot), [snapshot]);
}

/** Remember provider observations for reopening the same DNS view. */
export function useRememberSetup(kind: ProviderStateKind, value: unknown) {
	const snapshot = useContext(SetupSnapshotContext);
	useEffect(() => {
		if (snapshot && value) rememberState(snapshot, kind, value);
	}, [snapshot, kind, value]);
}
export function useRememberResendKey(configured: boolean | null) {
	const snapshot = useContext(SetupSnapshotContext);
	useEffect(() => {
		if (snapshot && configured !== null) rememberResend(snapshot, configured);
	}, [snapshot, configured]);
}
