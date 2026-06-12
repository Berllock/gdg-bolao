import { useState, useEffect, useMemo } from 'react';
import { Sidebar } from './components/Sidebar';
import { Login } from './components/Login';
import { Dashboard } from './components/Dashboard';
import { MATCHES, INITIAL_MONEY, calculateMatchScore, loadJSON, saveJSON, ACTUAL_SEMIFINALISTS } from './data';
import { User, Prediction, LeaderboardEntry, UserStats, Match, LoginCredentials } from './types';
import {
  createProfile,
  DuplicateEmailError,
  isSupabaseConfigured,
  loadBolaoData,
  savePrediction,
  saveSemifinals,
  subscribeToBolaoChanges,
} from './lib/bolaoRepository';

const seedUsers: User[] = [
  { id: '9dd2be0b-7dd7-4d40-83db-d02d0503a0a1', name: 'Luiza Dev', email: 'luiza@dev' },
  { id: 'ad6bfb32-7064-4eea-bad6-6cf3f932deab', name: 'Rafa Cloud', email: 'rafa@cloud' },
  { id: 'a2d74b1d-589d-4de3-a4d5-38ed9ce15a3d', name: 'Bruno Android', email: 'bruno@android' },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [predictions, setPredictions] = useState<Record<string, Record<string, Prediction>>>({});
  const [semifinals, setSemifinals] = useState<Record<string, string[]>>({});
  const [participants, setParticipants] = useState<User[]>(seedUsers);
  const [liveMatches, setLiveMatches] = useState<Match[]>(MATCHES);
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Busca dados dinâmicos da API Full-Stack via Football-Data.org
  useEffect(() => {
    fetch('/api/matches')
      .then(res => res.json())
      .then(data => {
        if (!data.fallback && data.matches && data.matches.length > 0) {
          // Faz um merge dos dados da API com os MATCHES base
          const apiMatches = data.matches.map((apiMatch: any) => {
            return {
              id: `api-${apiMatch.id}`,
              stage: apiMatch.group || apiMatch.stage || 'Copa do Mundo',
              date: new Date(apiMatch.utcDate).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
              home: apiMatch.homeTeam?.name || 'A definir',
              away: apiMatch.awayTeam?.name || 'A definir',
              homeFlag: '🏳️', // Default fallback
              awayFlag: '🏳️', // Default fallback
              result: apiMatch.status === 'FINISHED' ? { home: apiMatch.score?.fullTime?.home || 0, away: apiMatch.score?.fullTime?.away || 0 } : null,
              odds: { homeWin: 2.0, draw: 3.0, awayWin: 2.0 }, // APIs gratuitas geralmente não fornecem odds
            } as Match;
          });
          // Se tiver sucesso, sobrepõe ou adiciona. Vamos simplificar e expor os próximos/últimos jogos.
          // Para não quebrar quem tem aposta nos IDs mockados, mesclamos apenas se a api fornecer
          setLiveMatches((prev) => [...prev, ...apiMatches.slice(0, 10)]); // Mostrar os 10 eventos da api pra exemplificar
        }
      })
      .catch(console.error);
  }, []);

  const refreshRemoteData = async () => {
    if (!isSupabaseConfigured) return;

    try {
      const remoteData = await loadBolaoData();
      if (!remoteData) return;

      setParticipants(remoteData.users.length > 0 ? remoteData.users : seedUsers);
      setPredictions(remoteData.predictions);
      setSemifinals(remoteData.semifinals);
    } catch (error) {
      console.error('Erro ao carregar dados do Supabase:', error);
    }
  };

  // Carrega o estado inicial salvo localmente e, se configurado, sincroniza com o Supabase.
  useEffect(() => {
    const savedUser = loadJSON<User | null>('gdg-bh:user', null);
    if (savedUser && !savedUser.id.includes('@')) {
      setUser(savedUser);
    } else if (savedUser) {
      localStorage.removeItem('gdg-bh:user');
    }

    const savedPredictions = loadJSON<Record<string, Record<string, Prediction>>>('gdg-bh:predictions', {});
    setPredictions(savedPredictions);

    const savedSemifinals = loadJSON<Record<string, string[]>>('gdg-bh:semifinals', {});
    setSemifinals(savedSemifinals);

    refreshRemoteData();
    const unsubscribe = subscribeToBolaoChanges(refreshRemoteData);
    return () => unsubscribe?.();
  }, []);

  const calculateUserStats = (userId: string): UserStats => {
    const userPredictions = predictions[userId] || {};
    let totalPoints = 0;
    let totalExact = 0;
    let totalMoney = INITIAL_MONEY;
    let semiPts = 0;

    const userSemis = semifinals[userId] || [];
    userSemis.forEach(teamId => {
       if (ACTUAL_SEMIFINALISTS.includes(teamId)) semiPts += 10;
    });

    liveMatches.forEach(match => {
      const pred = userPredictions[match.id];
      if (pred && Object.keys(pred).length > 0) {
        // Se a partida já tiver resultado, calcula a pontuação e retorno da aposta
        if (match.result) {
           const score = calculateMatchScore(pred, match.result);
           totalPoints += score.points;
           if (score.exact) totalExact += 1;

           const stake = pred.stake || 0;
           if (stake > 0) {
              totalMoney -= stake; // Deduz valor investido
              if (score.correctOutcome) {
                 let odd = match.odds.draw;
                 if (pred.home > pred.away) odd = match.odds.homeWin;
                 else if (pred.home < pred.away) odd = match.odds.awayWin;
                 totalMoney += stake * odd; // Adiciona ganhos da Odd
              }
           }
        } else {
           // Deduz temporariamente apostas ativas aguardando resultado do jogo
           const stake = pred.stake || 0;
           totalMoney -= stake;
        }
      }
    });

    return {
      points: totalPoints,
      exactScores: totalExact,
      virtualMoney: totalMoney,
      semifinalPoints: semiPts
    };
  };

  // Calcula estatísticas do usuário atual com base em seus palpites
  const userStats = useMemo<UserStats>(() => {
    if (!user) return { points: 0, exactScores: 0, virtualMoney: INITIAL_MONEY, semifinalPoints: 0 };
    return calculateUserStats(user.id);
  }, [user, predictions, semifinals, liveMatches]);

  // Calcula o ranking global usando todos os participantes carregados do Supabase.
  const combinedLeaderboard = useMemo(() => {
    const usersById = new Map<string, User>();
    participants.forEach((participant) => usersById.set(participant.id, participant));
    if (user) usersById.set(user.id, user);

    return Array.from(usersById.values()).map<LeaderboardEntry>((participant) => ({
      ...participant,
      ...calculateUserStats(participant.id),
    })).sort((a, b) =>
      b.points - a.points || b.virtualMoney - a.virtualMoney || a.name.localeCompare(b.name)
    );
  }, [participants, user, predictions, semifinals, liveMatches]);

  // Ranking separado para as semifinais
  const semifinalLeaderboard = useMemo(() => {
    return [...combinedLeaderboard].sort((a, b) => 
      b.semifinalPoints - a.semifinalPoints || a.name.localeCompare(b.name)
    );
  }, [combinedLeaderboard]);

  const handleUpdateSemifinals = (teams: string[]) => {
    if (!user) return;
    setSemifinals(prev => {
       const newState = { ...prev, [user.id]: teams };
       saveJSON('gdg-bh:semifinals', newState);
       return newState;
    });

    saveSemifinals(user.id, teams).catch((error) => {
      console.error('Erro ao sincronizar semifinalistas com Supabase:', error);
    });
  };

  // Salva novos palpites do usuário logado
  const handleUpdatePrediction = (matchId: string, prediction: Prediction) => {
    if (!user) return;
    
    setPredictions(prev => {
      const updatedUserPreds = {
        ...(prev[user.id] || {}),
        [matchId]: prediction
      };
      const newState = { ...prev, [user.id]: updatedUserPreds };
      saveJSON('gdg-bh:predictions', newState);
      
      return newState;
    });

    savePrediction(user.id, matchId, prediction).catch((error) => {
      console.error('Erro ao sincronizar palpite com Supabase:', error);
    });
  };

  const handleLogin = async (credentials: LoginCredentials) => {
    setLoginError('');
    setIsLoggingIn(true);

    try {
      const newUser = await createProfile(credentials);
      setUser(newUser);
      saveJSON('gdg-bh:user', newUser);
      setParticipants(prev => {
        const exists = prev.some(participant => participant.id === newUser.id);
        return exists ? prev.map(participant => participant.id === newUser.id ? newUser : participant) : [...prev, newUser];
      });

      refreshRemoteData();
    } catch (error) {
      console.error('Erro ao resolver perfil do usuário:', error);
      setLoginError(
        error instanceof DuplicateEmailError
          ? error.message
          : 'Nao foi possivel entrar no bolao agora. Tente novamente.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('gdg-bh:user');
  };

  return (
    <div className="min-h-screen bg-[#F0F8F1] text-[#002776] font-sans antialiased relative">
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(circle at top left, rgba(0, 155, 58, 0.1), transparent 32rem), radial-gradient(circle at bottom right, rgba(254, 223, 0, 0.15), transparent 28rem)'
      }} />
      <div className="relative z-10 grid grid-cols-1 xl:grid-cols-[20rem_minmax(0,1fr)] gap-6 max-w-7xl mx-auto p-4 sm:p-6 min-h-screen">
        <Sidebar />
        
        <main className="border border-white/70 bg-white/90 shadow-[0_8px_30px_rgba(0,39,118,0.06)] backdrop-blur-xl rounded-3xl p-6 md:p-8">
          {!user ? (
            <Login onLogin={handleLogin} error={loginError} isLoading={isLoggingIn} />
          ) : (
            <Dashboard 
              user={user}
              matches={liveMatches}
              predictions={predictions[user.id] || {}}
              semifinals={semifinals[user.id] || []}
              leaderboard={combinedLeaderboard}
              semifinalLeaderboard={semifinalLeaderboard}
              onUpdatePrediction={handleUpdatePrediction}
              onUpdateSemifinals={handleUpdateSemifinals}
              onLogout={handleLogout}
              stats={userStats}
            />
          )}
        </main>
      </div>
    </div>
  );
}
