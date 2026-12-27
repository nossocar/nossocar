// O relógio do NossoCAR: avisa o GitHub que está na hora. O agendamento do GitHub atrasa ou pula sem avisar; o do banco, em São Paulo, não.
// Só sabe pedir as tarefas desta lista, sempre no ramo main. Quem chama é o próprio banco, com um bilhete que vale uma vez e por cinco minutos.
const DADOS = ["norte", "nordeste", "bahia", "centro-oeste", "sudeste", "sul"].map((r) => "dados-" + r);
export const TAREFAS = {
  leitura: [["nossocar", "leitura.yml", { atraso: "8" }]],            // a do dia: lê tudo o que foi lido há mais de 8 horas
  reforco: [["nossocar", "leitura.yml", { atraso: "18" }]],           // só pega o que a do dia não conseguiu
  regioes: DADOS.map((r) => [r, "atualizar.yml", {}]),                // publica; sem leitura nova, termina em segundos
  ambientais: [["dados-ambientais", "noite.yml", {}]],               // mais alguns milhares de imóveis com reserva legal e APP
  consulta: [["nossocar", "consulta.yml", {}]],
  portal: [["nossocar", "portal.yml", {}]],
  vigia: [["nossocar", "vigia.yml", {}]],
};
const BILHETE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

/** amb: chave, usa(bilhete) -> tarefa ou null, anota(bilhete, resultado), pede(url, opções), espera(ms) */
export async function atende(req, amb) {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  const { bilhete } = await req.json().catch(() => ({}));
  if (!BILHETE.test(String(bilhete ?? ""))) return json({ erro: "sem bilhete" }, 401);
  const tarefa = await amb.usa(bilhete);
  if (!tarefa || !Object.hasOwn(TAREFAS, tarefa)) return json({ erro: "bilhete vencido, usado ou de outra tarefa" }, 401);
  const r = [];
  if (!amb.chave) r.push({ erro: "falta CHAVE_RELOGIO" });
  else for (const [repo, rotina, inputs] of TAREFAS[tarefa]) {
    let http = 0;
    for (const pausa of [0, 2000, 6000]) {                            // rede ou GitHub fora do ar: tenta mais duas vezes
      if (pausa) await amb.espera(pausa);
      try {
        const x = await amb.pede(`https://api.github.com/repos/nossocar/${repo}/actions/workflows/${rotina}/dispatches`, {
          method: "POST", body: JSON.stringify({ ref: "main", inputs }),
          headers: { authorization: `Bearer ${amb.chave}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "NossoCAR-relogio" } });
        http = x.status;
        await x.body?.cancel();
      } catch { http = 0; }
      if (http && http < 500 && http !== 429) break;
    }
    r.push({ repo, rotina, http });
  }
  const certo = r.every((x) => x.http >= 200 && x.http < 300);
  await amb.anota(bilhete, { certo, r });
  return json({ tarefa, certo, r }, certo ? 200 : 502);
}
