# AgendaGo Web — Supabase + Vercel

App principal + Master (`/?master=1`), multi-empresa por link limpo (`/supervaidosa`), planos Pix QR (R$15/39/149), cadastro, agenda do cliente, bloqueio de vencida/suspensa, financeiro entradas/saídas.

## Passos do Luiz (uma vez)
1. supabase.com → New project (grátis, região São Paulo se houver).
2. SQL Editor → colar e rodar `supabase/migrations/0001_agendago.sql`.
3. Project Settings → API: copiar **Project URL** e **anon public key** (não é senha; nunca colar service_role).
4. Na Vercel, projeto `agendago` → Settings → Environment Variables, adicionar (ver `.env.example`):
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PIX_KEY`, `PIX_NAME`, `SUPPORT_WHATSAPP`.
   Colar direto lá — não mandar segredo em chat.
5. Redeploy na Vercel. Testar: abrir site → plano → QR no banco (sem pagar) → cadastro teste → `/?master=1` aprovar → abrir `/slug` e agendar.

## Honesto / limites do piloto
- Sem Supabase configurado, site abre em modo prévia e não salva.
- Aprovação do Pix é 1 toque no Master (webhook automático = fase 2).
- Login lojista completo/Auth e policies por dono = fase 2 antes de escalar; SQL traz políticas abertas de piloto, comentadas.
- URL bonita grátis: `agendago-*.vercel.app/supervaidosa`. Domínio próprio depois.

## Fluxo atual
Plano → criar conta (empresa/usuário/senha) → conta criada com status → aba Assinatura → forma de pagamento Pix (só aí QR/copia-e-cola) → "Já paguei" → Master aprova. Login livre mesmo pendente/vencida; continuar depois sem travar.
Master (`/?master=1`): tela de login usuário/senha. Usuário padrão `master` (trocar com `MASTER_USER` na Vercel); definir `MASTER_PASSWORD` na Vercel — sem ela, login mostra erro de configuração e ninguém entra. Sessão de 12h, botão Sair no Master.
