export interface Match {
  id: string;
  stage: string;
  date: string;
  home: string;
  away: string;
  homeFlag: string;
  awayFlag: string;
  result: { home: number; away: number } | null;
  odds: {
    homeWin: number;
    draw: number;
    awayWin: number;
  };
}

export interface Prediction {
  home: number | '';
  away: number | '';
  stake: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
}

export type LoginCredentials = Pick<User, 'name' | 'email'>;

export interface UserStats {
  points: number;
  exactScores: number;
  virtualMoney: number;
  semifinalPoints: number;
}

export interface LeaderboardEntry extends User, UserStats {}

export interface Team {
  id: string;
  name: string;
  flag: string;
}
