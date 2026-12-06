import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

/** Machine details (build volume, its source, manual entry): a dialog from the machine picker, the palette and the next step. */
export const machineDetailsStore = createStore<{ open: boolean }>()(() => ({ open: false }));
export const setMachineDetailsOpen = (open: boolean) => machineDetailsStore.setState({ open });
export const useMachineDetailsOpen = () => useStore(machineDetailsStore, (s) => s.open);
