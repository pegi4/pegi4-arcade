import type { OnlineWindow } from '../../game/state';
import type { Online } from '../online';
import { Account } from './Account';
import { Leaderboard } from './Leaderboard';
import { SaveChoice } from './SaveChoice';
import './online.css';

export function OnlineWindows({ open, online }: { open: OnlineWindow; online: Online }) {
  if (open === 'board') return <Leaderboard online={online} />;
  if (open === 'account') return <Account online={online} />;
  return <SaveChoice online={online} />;
}
