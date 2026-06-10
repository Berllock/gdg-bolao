import { Prediction, User } from '../types';
import { supabase } from './supabase';

type PredictionRow = {
  user_id: string;
  match_id: string;
  home_score: number | null;
  away_score: number | null;
  stake: number | null;
};

type ProfileRow = {
  id: string;
  name: string;
  email: string;
};

type SemifinalPickRow = {
  user_id: string;
  team_id: string;
};

export type RemoteBolaoData = {
  users: User[];
  predictions: Record<string, Record<string, Prediction>>;
  semifinals: Record<string, string[]>;
};

export const isSupabaseConfigured = Boolean(supabase);

const rowsToPredictions = (rows: PredictionRow[]) => {
  return rows.reduce<Record<string, Record<string, Prediction>>>((acc, row) => {
    acc[row.user_id] = {
      ...(acc[row.user_id] || {}),
      [row.match_id]: {
        home: row.home_score ?? '',
        away: row.away_score ?? '',
        stake: row.stake ?? 0,
      },
    };

    return acc;
  }, {});
};

const rowsToSemifinals = (rows: SemifinalPickRow[]) => {
  return rows.reduce<Record<string, string[]>>((acc, row) => {
    acc[row.user_id] = [...(acc[row.user_id] || []), row.team_id];
    return acc;
  }, {});
};

export async function loadBolaoData(): Promise<RemoteBolaoData | null> {
  if (!supabase) return null;

  const [profilesResult, predictionsResult, semifinalsResult] = await Promise.all([
    supabase.from('profiles').select('id, name, email').order('name'),
    supabase.from('predictions').select('user_id, match_id, home_score, away_score, stake'),
    supabase.from('semifinal_picks').select('user_id, team_id'),
  ]);

  const error = profilesResult.error || predictionsResult.error || semifinalsResult.error;
  if (error) {
    throw error;
  }

  const users = (profilesResult.data || []).map((profile: ProfileRow) => ({
    id: profile.id,
    name: profile.name,
    email: profile.email,
  }));

  return {
    users,
    predictions: rowsToPredictions((predictionsResult.data || []) as PredictionRow[]),
    semifinals: rowsToSemifinals((semifinalsResult.data || []) as SemifinalPickRow[]),
  };
}

export async function saveProfile(user: User) {
  if (!supabase) return;

  const { error } = await supabase.from('profiles').upsert({
    id: user.id,
    name: user.name,
    email: user.email,
  });

  if (error) throw error;
}

export async function savePrediction(userId: string, matchId: string, prediction: Prediction) {
  if (!supabase) return;

  const { error } = await supabase.from('predictions').upsert({
    user_id: userId,
    match_id: matchId,
    home_score: prediction.home === '' ? null : prediction.home,
    away_score: prediction.away === '' ? null : prediction.away,
    stake: prediction.stake,
  });

  if (error) throw error;
}

export async function saveSemifinals(userId: string, teams: string[]) {
  if (!supabase) return;

  const { error: deleteError } = await supabase
    .from('semifinal_picks')
    .delete()
    .eq('user_id', userId);

  if (deleteError) throw deleteError;
  if (teams.length === 0) return;

  const { error: insertError } = await supabase
    .from('semifinal_picks')
    .insert(teams.map((teamId) => ({ user_id: userId, team_id: teamId })));

  if (insertError) throw insertError;
}

export function subscribeToBolaoChanges(onChange: () => void) {
  if (!supabase) return null;

  const channel = supabase
    .channel('bolao-db-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'predictions' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'semifinal_picks' }, onChange)
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
