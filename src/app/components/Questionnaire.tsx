import { useEffect, useMemo, useRef, useState } from "react";
import { questionnaireExport } from "../questionnaire.js";
import { embedded, sendToApp } from "../nativeMap";
import { ChevronDown } from "lucide-react";
import "../../styles/city-sections.css";

const STORAGE_KEY = "saifen.behavior_profile.v1";

type Mode = "single" | "multi";

type Question = {
  id: string;
  label: string;
  options: string[];
  mode: Mode;
  exclusive?: string;
};

type Section = {
  id: string;
  title: string;
  hint: string;
  questions: Question[];
  // só aparece se a resposta da pergunta `dependsOn` não for "não"
  dependsOn?: string;
  skipWhen?: string;
};

// Uma tela, quatro seções. As 4 sub-perguntas de compartilhamento só
// aparecem quando o usuário admite que cede o aparelho a terceiros —
// antes elas quebravam o fluxo no meio, empurrando 4 telas extras.
const SECTIONS: Section[] = [
  {
    id: "rotina",
    title: "Rotina",
    hint: "Onde e quando você usa o aparelho.",
    questions: [
      {
        id: "mobilidade",
        label: "Como você usa o celular na maior parte do dia?",
        mode: "single",
        options: [
          "Transporte público",
          "Carro (suporte / Bluetooth)",
          "Caminhando pela rua",
          "Parado (escritório / casa)",
        ],
      },
      {
        id: "picos",
        label: "Quando é o pico de uso?",
        mode: "single",
        options: ["Manhã e noite", "Horário comercial", "Madrugada", "Sem padrão fixo"],
      },
      {
        id: "locais",
        label: "Locais onde o celular deve ter menos restrição",
        mode: "multi",
        options: ["Casa", "Trabalho", "Casa de familiares", "Academia", "Outros"],
      },
      {
        id: "aglomeracao",
        label: "Com que frequência você vai a locais muito movimentados ou de alto risco de furto?",
        mode: "single",
        options: ["Diariamente", "Fins de semana", "Raramente", "Nunca"],
      },
    ],
  },
  {
    id: "compartilhamento",
    title: "Compartilhamento",
    hint: "Quem usa seu aparelho.",
    questions: [
      {
        id: "terceiros",
        label: "Quem tem acesso ao seu celular desbloqueado?",
        mode: "multi",
        exclusive: "Ninguém além de mim",
        options: ["Filhos / crianças", "Cônjuge / parceiro(a)", "Amigos / colegas", "Ninguém além de mim"],
      },
    ],
  },
  {
    id: "compartilhamento-detalhe",
    title: "Compartilhamento · detalhe",
    hint: "Como o aparelho é usado por outras pessoas.",
    dependsOn: "terceiros",
    skipWhen: "Ninguém além de mim",
    questions: [
      {
        id: "uso_terceiros",
        label: "Para que costumam usar quando está com terceiros?",
        mode: "multi",
        options: ["Vídeos / jogos", "Chamadas / fotos", "Navegação sob minha supervisão"],
      },
      {
        id: "frequencia_emprestimo",
        label: "Com que frequência empresta ou deixa o aparelho com outra pessoa?",
        mode: "single",
        options: ["Diariamente", "1 a 2 vezes por semana", "Raras vezes no mês", "Nunca"],
      },
      {
        id: "modo_visitante",
        label: "Prefere ativar um 'Modo Visitante' manualmente?",
        mode: "single",
        options: ["Sim, botão rápido", "Não, detectar automaticamente"],
      },
      {
        id: "acao_imediata",
        label: "O que fazer quando o sistema detectar outra pessoa usando?",
        mode: "single",
        options: [
          "Bloquear a tela",
          "Bloquear só apps sensíveis (banco, mensagens, fotos)",
          "Pedir PIN / biometria na próxima ação",
        ],
      },
    ],
  },
  {
    id: "protecao",
    title: "Proteção",
    hint: "O que travar e como destravar.",
    questions: [
      {
        id: "apps_criticos",
        label: "Bloquear primeiro ao menor sinal de anomalia",
        mode: "multi",
        options: [
          "Bancos e carteiras digitais",
          "WhatsApp / e-mail / redes",
          "Galeria de fotos",
          "Configurações do sistema",
        ],
      },
      {
        id: "reauth",
        label: "Em desvio leve, como reautenticar?",
        mode: "single",
        options: ["Biometria discreta", "PIN de 4 dígitos", "Bloqueio total sem aviso"],
      },
      {
        id: "tempo_limite",
        label: "Quanto tempo parado antes de exigir validação reforçada?",
        mode: "single",
        options: ["Imediato", "1 a 5 minutos", "Mais de 15 minutos"],
      },
      {
        id: "ancoras",
        label: "O que conta como 'âncora de confiança' para não bloquear?",
        mode: "multi",
        exclusive: "Nada",
        options: ["Smartwatch no pulso", "Fone Bluetooth conectado", "Som do carro", "Nada"],
      },
    ],
  },
  {
    id: "contexto",
    title: "Contexto",
    hint: "Fora da sua rotina.",
    questions: [
      {
        id: "fora_rotina",
        label: "Como o sistema deve agir fora da sua rotina?",
        mode: "single",
        options: ["Aumentar a rigidez", "Manter o padrão", "Avisar antes de bloquear"],
      },
      {
        id: "gps",
        label: "Com o GPS ativo no suporte, deve suspender o bloqueio?",
        mode: "single",
        options: ["Sim, manter desbloqueado", "Não, continuar monitorando"],
      },
    ],
  },
];

export default function Questionnaire({ active = true, onComplete }: {
  active?: boolean;
  onComplete: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [isSkipping, setIsSkipping] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  // A WebView permanece montada ao trocar de aba. Libere o foco sem apagar as respostas.
  useEffect(() => {
    const element = dialog.current;
    if (!element || !active) return;
    element.showModal();
    return () => element.close();
  }, [active]);

  // Limpa o rascunho gravado automaticamente por versões anteriores.
  useEffect(() => {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* Storage indisponível. */ }
  }, []);

  // Uma seção condicional só entra depois de a pergunta-pai ser respondida
  // E de a resposta não ser a que dispensa o detalhe. Três casos, na ordem:
  //   1. sem resposta ainda -> oculta
  //   2. resposta == skipWhen -> oculta
  //   3. caso contrário -> visível
  const visibleSections = useMemo(
    () =>
      SECTIONS.filter((s) => {
        if (!s.dependsOn) return true;
        const parent = answers[s.dependsOn] ?? [];
        if (parent.length === 0) return false;
        if (s.skipWhen && parent.includes(s.skipWhen)) return false;
        return true;
      }),
    [answers]
  );

  const allQuestions = useMemo(() => visibleSections.flatMap((s) => s.questions), [visibleSections]);
  const answered = allQuestions.filter((q) => (answers[q.id] ?? []).length > 0).length;
  const total = allQuestions.length;
  const complete = total > 0 && answered === total;

  const toggle = (q: Question, opt: string) => {
    setAnswers((prev) => {
      const cur = prev[q.id] ?? [];
      if (q.mode === "multi" && cur.includes(opt)) {
        return { ...prev, [q.id]: cur.filter(value => value !== opt) };
      }
      if (q.mode === "single" || opt === q.exclusive) return { ...prev, [q.id]: [opt] };
      return { ...prev, [q.id]: [...cur.filter(value => value !== q.exclusive), opt] };
    });
  };

  const download = () => {
    const result = questionnaireExport(allQuestions, answers);
    if (!result) return;
    if (embedded) {
      sendToApp({ type: "share", result });
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(result)], { type: "application/json" }));
    const link = document.createElement("a");
    link.download = "saifen-respostas.json";
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <dialog ref={dialog} className="city-survey" aria-labelledby="survey-title"
      onCancel={event => { event.preventDefault(); setIsSkipping(value => !value); }}>
      {isSkipping ? (
        <div className="city-skip">
          <h2 id="survey-title">Pular o questionário?</h2>
          <p>As respostas serão descartadas. O mapa continua disponível.</p>
          <footer>
            <button autoFocus onClick={() => setIsSkipping(false)}>Voltar</button>
            <button className="city-action" onClick={onComplete}>Sim, pular</button>
          </footer>
        </div>
      ) : (
        <>
          <header>
            <h2 id="survey-title">Questionário opcional</h2>
            <span>{answered}/{total}</span>
          </header>
          <progress value={answered} max={total} aria-label="Perguntas respondidas" />
          <div className="city-questions">
            <p>As respostas ficam só nesta tela. Ao terminar, você pode exportar uma cópia antes de sair.</p>
            {visibleSections.map(section => {
              const open = !collapsed[section.id];
              const count = section.questions.filter(q => answers[q.id]?.length).length;
              return (
                <section key={section.id}>
                  <button aria-expanded={open} onClick={() => setCollapsed(c => ({ ...c, [section.id]: open }))}>
                    <span>{section.title}<small>{section.hint}</small></span>
                    {count}/{section.questions.length}
                    <ChevronDown size={18} aria-hidden />
                  </button>
                  {open && section.questions.map(question => (
                    <fieldset key={question.id}>
                      <legend>{question.label}
                        {question.mode === "multi" && <small>Escolha uma ou mais opções</small>}
                      </legend>
                      {question.options.map(option => (
                        <label key={option}>
                          <input type={question.mode === "multi" ? "checkbox" : "radio"}
                            name={question.id} checked={answers[question.id]?.includes(option) ?? false}
                            onChange={() => toggle(question, option)} />
                          {option}
                        </label>
                      ))}
                    </fieldset>
                  ))}
                </section>
              );
            })}
          </div>
          <footer>
            <button onClick={() => setIsSkipping(true)}>Pular</button>
            {complete && <button onClick={download}>{embedded ? "Exportar JSON" : "Baixar JSON"}</button>}
            <button className="city-action" onClick={onComplete} disabled={!complete}>Concluir</button>
          </footer>
        </>
      )}
    </dialog>
  );
}
