import type { Command } from '../model/types';

// Commands are stored with their params erased; callers know the param type of the id they run.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyCommand = Command<any>;
const commands = new Map<string, AnyCommand>();

export function registerCommand<P>(cmd: Command<P>): Command<P> {
  if (commands.has(cmd.id)) throw new Error(`Command ${cmd.id} registered twice`);
  commands.set(cmd.id, cmd);
  return cmd;
}
export const getCommand = (id: string): AnyCommand | undefined => commands.get(id);
export const allCommands = (): AnyCommand[] => [...commands.values()];
