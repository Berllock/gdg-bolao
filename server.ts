import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Endpoint para buscar jogos da API pública (Football-Data.org)
  app.get("/api/matches", async (req, res) => {
    try {
      const apiKey = process.env.FOOTBALL_API_KEY;
      if (!apiKey) {
        // Se a chave não for fornecida, informamos o frontend para usar dados mockados
        return res.status(200).json({ 
          warning: "API Key não configurada", 
          fallback: true,
          matches: []
        });
      }

      // 'WC' é o id da Copa do Mundo (FIFA World Cup) no football-data
      const response = await fetch("https://api.football-data.org/v4/competitions/WC/matches", {
        headers: {
          "X-Auth-Token": apiKey
        }
      });
      
      if (!response.ok) {
        throw new Error(`Ocorreu um erro na API: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      res.json({ fallback: false, matches: data.matches });
      
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: String(err) });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
