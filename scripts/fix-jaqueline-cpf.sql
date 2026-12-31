-- =============================================================================
-- Correção de CPF na tabela `users` (PostgreSQL / Google Cloud SQL)
-- Atleta: Jaqueline Aquino Reis Nunes
-- De:     05309621601 (CPF pertencente a Fernando Alcântara Nunes)
-- Para:   04274179613
-- =============================================================================
-- Como executar:
--   psql "$DATABASE_URL" -f scripts/fix-jaqueline-cpf.sql
-- ou cole diretamente no Cloud SQL Studio (Google Cloud Console).
-- =============================================================================

BEGIN;

-- 1. Atualiza o CPF da atleta Jaqueline Aquino Reis Nunes para 04274179613,
--    garantindo que o CPF de destino ainda não pertença a outro registro.
UPDATE users
SET cpf = '04274179613'
WHERE regexp_replace(COALESCE(cpf, ''), '\D', '', 'g') = '05309621601'
  AND (
    translate(lower(COALESCE(name, '')), 'áàãâäéèêëíìîïóòõôöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')
      LIKE '%jaqueline%'
    OR translate(lower(COALESCE(full_name, '')), 'áàãâäéèêëíìîïóòõôöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')
      LIKE '%jaqueline%'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM users u2
    WHERE regexp_replace(COALESCE(u2.cpf, ''), '\D', '', 'g') = '04274179613'
      AND u2.id <> users.id
  )
RETURNING id, name, full_name, cpf, email;

-- 2. Caso o registro da Jaqueline ainda esteja sem CPF (NULL/vazio),
--    preenche diretamente para 04274179613 sem conflitar com nenhum outro usuário.
UPDATE users
SET cpf = '04274179613'
WHERE (cpf IS NULL OR TRIM(cpf) = '')
  AND (
    translate(lower(COALESCE(name, '')), 'áàãâäéèêëíìîïóòõôöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')
      LIKE '%jaqueline%aquino%'
    OR translate(lower(COALESCE(full_name, '')), 'áàãâäéèêëíìîïóòõôöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')
      LIKE '%jaqueline%aquino%'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM users u2
    WHERE regexp_replace(COALESCE(u2.cpf, ''), '\D', '', 'g') = '04274179613'
  )
RETURNING id, name, full_name, cpf, email;

-- 3. Conferência final (somente colunas de verificação)
SELECT id, name, full_name, cpf, email
FROM users
WHERE cpf IN ('04274179613', '05309621601')
   OR translate(lower(COALESCE(name, full_name, '')), 'áàãâäéèêëíìîïóòõôöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')
      LIKE '%jaqueline%';

COMMIT;
