# ERP ACEAM Monorepo

Monorepo ERP com React, Vite, shadcn base, Fastify, Turborepo e pnpm workspaces.

## Estrutura

- `apps/web`: frontend React com Vite.
- `apps/api`: API Fastify.
- `packages/shared-types`: modelos compartilhados.
- `packages/shared-ui`: componentes React compartilhados.
- `packages/rh-core`: regras e utilitarios de RH.

## Comandos e Build

```bash
pnpm install
pnpm dev

pnpm --filter @erp/api dev
pnpm --filter @erp/web dev



## build
cd /home/inovacao/integra-rh
pnpm build          # builda api + web juntos


```
## reinciar o pm2

cp -r apps/web/dist/* /var/www/integra/    # atualiza o front servido pelo nginx
pm2 restart integra-api                     # atualiza a API (recarrega o dist/server.js novo)

## tudo junto
sudo cp /home/inovacao/integra-rh/deploy/nginx/integra.conf /etc/nginx/sites-available/integra && sudo nginx -t && sudo systemctl reload nginx


Por padrao, o web roda em `http://localhost:5173` e a API em `http://localhost:3333`.


# conferir se se há serviço rodando

ss -ltnp | grep -E ':(3000|3002|5173) '


pkill -f "turbo dev"; pkill -f "tsx watch"; pkill -f "vite --host"; sleep 2; fuser -k -9 3002/tcp 5173/tcp 2>/dev/null; ss -ltnp | grep -E ':(3002|5173) ' || echo "3002 e 5173 livres"
