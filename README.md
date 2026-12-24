# AgendaGo Web v2.0.0

AgendaGo é um sistema de agendamento por link para pequenos negócios, com painel do lojista, área Master, cobrança por Pix e gestão de horários.

## Arquitetura v2

- **Identidade:** Supabase Auth com e-mail e senha. Não existe mais login de lojista por usuário/senha próprio.
- **Autorização:** RLS por empresa, com o vínculo entre empresa e usuário autenticado em `companies.owner_user_id`.
- **Operações privilegiadas:** endpoints server-side usam `SUPABASE_SERVICE_ROLE_KEY`; essa chave nunca pode ser enviada ao navegador.
- **Agendamentos públicos:** a página pública lê apenas disponibilidade sem dados do cliente. Consulta e cancelamento exigem código + WhatsApp no endpoint server-side.
- **Master:** autenticação separada por `MASTER_USER` / `MASTER_PASSWORD`, com operações no servidor.
- **Pagamentos:** solicitação do lojista é autenticada e validada no servidor. A confirmação de Pix continua manual pela área Master.
- **Versão:** `2.0.0` (tag `v2.0.0` deve ser criada somente após validação do preview e aprovação do deploy).

## Desenvolvimento

Requer Node.js 22 ou superior.

```bash
npm test
npm run check
```

A aplicação é estática e as funções em `api/` são executadas como funções serverless na Vercel.

## Variáveis de ambiente da Vercel

Configure em **Settings → Environment Variables**. Não envie segredos por chat nem os coloque em variáveis públicas.

| Variável | Uso |
|---|---|
| `SUPABASE_URL` | URL do projeto Supabase |
| `SUPABASE_ANON_KEY` | Chave pública usada pelo cliente Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave privada, somente nas funções server-side |
| `MASTER_USER` | Usuário da área Master (opcional, padrão `master`) |
| `MASTER_PASSWORD` | Senha forte da área Master |
| `PIX_KEY` | Chave Pix exibida no fluxo de pagamento |
| `PIX_NAME` | Nome do recebedor |
| `SUPPORT_WHATSAPP` | WhatsApp de suporte, com DDI/DDD |

Consulte `.env.example` para a lista-base. A `SUPABASE_SERVICE_ROLE_KEY` deve ficar apenas no ambiente server-side da Vercel.

## Preparação do Supabase para o deploy

**Não aplique as migrações até decidir iniciar o deploy.** Antes disso, faça backup e confirme que está no projeto correto.

Execute os arquivos SQL nesta ordem, no SQL Editor do projeto Supabase:

1. `supabase/migrations/0001_agendago.sql`
2. `supabase/migrations/20261224190000_security_hardening.sql`
3. `supabase/migrations/20261224210000_booking_integrity.sql`
4. `supabase/migrations/20261224230000_public_surface.sql`

A primeira migração cria o esquema-base do piloto. A segunda remove as políticas abertas do piloto e aplica isolamento por usuário/empresa. A terceira impede conflitos de horário mesmo em gravações concorrentes.

Configure também em **Authentication → URL Configuration**:
- Site URL: domínio de produção do AgendaGo.
- Redirect URLs: domínio de produção e domínio de preview usado nos testes, incluindo `/?reset=1`.

Configure confirmação de e-mail e SMTP de produção antes de aceitar lojistas reais.

## Contas de teste existentes

O login antigo por usuário/senha e hashes próprios foi aposentado. Contas de teste antigas não são convertidas automaticamente para Supabase Auth. Se precisar delas no preview, recrie os usuários de teste no Supabase Auth usando e-mails de teste e associe cada empresa ao ID correto em `auth.users`. Não apague registros antigos como parte deste deploy; faça backup e qualquer migração de dados separadamente.

O projeto Supabase inspecionado durante a preparação não tinha tabelas públicas nem migrações registradas. Nenhuma conta ou registro foi apagado e nenhuma migração foi aplicada.

## Checklist de deploy

1. Revisar e aprovar a PR de release.
2. Configurar variáveis privadas da Vercel.
3. Fazer backup do Supabase.
4. Aplicar as três migrações na ordem acima.
5. Publicar o commit da PR em um Preview da Vercel.
6. Testar: cadastro, confirmação de e-mail, login, recuperação de senha, isolamento entre empresas, agendamento, conflito de horários, consulta/cancelamento, solicitação de pagamento e operações Master.
7. Confirmar logs e comportamento do preview.
8. Só então integrar em `main`, criar a tag `v2.0.0` e promover o deploy de produção.

## Segurança e limitações conhecidas

- `/api/data` foi mantida apenas como rota aposentada e responde HTTP 410; o antigo fluxo de autenticação não pode ser usado.
- Há throttling básico em memória nas funções serverless. Antes de abrir cadastro público em escala, configure rate limiting distribuído e WAF.
- A aprovação de Pix é manual. Não há webhook bancário automático.
- Não há migração automática de credenciais antigas para Supabase Auth.
- Consulte `SECURITY.md` para o estado de segurança e detalhes de implantação.

## Estado desta branch

Esta é uma release candidate preparada para revisão e deploy futuro. Não está publicada em produção, não alterou variáveis da Vercel e não aplicou migrações no Supabase.
