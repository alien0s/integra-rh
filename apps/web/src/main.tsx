import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import { App } from "./App";
import { ThemeProvider } from "./components/theme-provider";
import { AuthProvider, PersonificacaoProvider } from "./features/auth";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider defaultTheme="system" storageKey="theme">
      <BrowserRouter>
        <AuthProvider>
          <PersonificacaoProvider>
            <App />
          </PersonificacaoProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>
);

// Só no site publicado, e depois que a página carregou: medir não pode atrasar
// nada. Se falhar (ex.: versão nova publicada no meio), o sistema segue igual.
if (import.meta.env.PROD) {
  const iniciar = () => {
    import("./lib/velocidade").then((m) => m.medirVelocidade()).catch(() => {});
  };
  if (document.readyState === "complete") iniciar();
  else window.addEventListener("load", iniciar, { once: true });
}
