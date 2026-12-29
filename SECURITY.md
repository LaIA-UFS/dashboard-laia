# Segurança e privacidade do LaIAMAP

Relate um incidente pelo canal privado da Presidência. Informe a data, a área afetada e o tipo de dado. Não publique capturas de tela, registros de reuniões, credenciais ou dados pessoais em issues, commits ou logs.

## Projeto aberto

Toda mudança no LaIAMAP deve preservar a segurança dos dados e das operações mesmo que terceiros conheçam todo o código, as rotas, a arquitetura e a documentação. O sigilo de uma URL, a ocultação de um botão ou a ausência de documentação nunca substituem o controle de acesso.

### Critérios para concluir uma mudança

1. **Planejamento.** Identifique os dados envolvidos, quem pode agir sobre cada recurso e quais serviços receberão informações. Justifique qualquer ampliação de acesso ou de retenção.
2. **Implementação.** Valide no servidor a identidade e a permissão para cada operação e recurso protegido. Negue por padrão. Limite as permissões das integrações e mantenha credenciais fora do repositório e do cliente.
3. **Privacidade.** Colete e devolva apenas o necessário. Revise logs, mensagens de erro, artefatos públicos e cópias de segurança. Use dados fictícios em testes e exemplos.
4. **Verificação.** Para cada regra de acesso alterada, teste um caso permitido e um negado. Quando aplicável, cubra outra titularidade, sessão revogada ou expirada e falha da integração. Confira também que a recusa não altera dados nem dispara entregas.
5. **Revisão.** Registre no pull request as evidências sem dados privados. Justifique itens inaplicáveis. Se a proteção depender de esconder a implementação ou faltar evidência de um controle necessário, corrija antes de integrar.

## Antes de contribuir

Configure o endereço privado de autoria fornecido pelo GitHub em Settings → Emails. O controle de identidade rejeita novos endereços pessoais e contabiliza separadamente os metadados legados já revisados. A exceção é restrita à autoria dos objetos antigos e não aceita o mesmo endereço em novos commits.

Use Node 22 atualizado e `npm ci`. A instalação configura os hooks deste repositório em clones sem hooks personalizados. Em ambientes com hooks próprios, integre `node scripts/check-security.mjs --staged` antes de cada commit e `node scripts/check-security.mjs --history` antes de cada push. Execute `npm run build` e `npm run security:check` antes de solicitar revisão. Os testes usam dados fictícios.

O verificador lê o índice Git, procura caminhos privados e padrões de credenciais e dados pessoais, e examina arquivos públicos e páginas geradas. Pode haver falsos positivos e informações que os padrões não reconhecem. Inspecione manualmente cada alteração, especialmente binários e anexos. Não inclua bases reais, fotos de integrantes, gravações, transcrições, relatórios internos ou arquivos de configuração preenchidos. Hooks locais podem ser ignorados e não se aplicam a envios pela web ou pela API.

## Recuperação e testes locais

Guarde as cópias Redis e DPAPI fora do repositório, inclusive as criptografadas. O Git e a Vercel ignoram arquivos com extensões RDB e DPAPI. O verificador também rejeita esses caminhos no índice, mesmo em inclusões forçadas. Não use dados reais como amostra de teste.

Execute `node --experimental-strip-types --test tests/backup-policy.test.mjs tests/session-flow.test.mjs` com Node 22.17 ou superior. Os testes usam um repositório descartável, SQLite em memória e serviços simulados. A validação do retorno do Google não requer credenciais da Liga. Em clones com hooks personalizados, preserve os existentes e integre também a checagem de mensagens com `node scripts/check-security.mjs --message "$1"` no hook `commit-msg`.

## Controles administrativos

- Mantenha a branch principal protegida contra remoção e envios forçados. Exija revisão de mudanças e uma verificação bem-sucedida antes da integração. Revise alterações em dependências, hooks, rotas, automações e arquivos de build.
- Ative a proteção contra envio de segredos, os alertas de segurança e as atualizações de dependências no GitHub. Revise semanalmente as correções propostas. Nunca forneça segredos ou permissões de escrita a fluxos de contribuições públicas.
- Restrinja credenciais reais ao ambiente Production da Vercel. Remova-as de Preview e Development. Use serviços e credenciais independentes em testes. Revise permissões dos colaboradores e integrações em cada troca de diretoria. A restrição das rotas em prévias não substitui a separação das variáveis no provedor.
- Use a credencial do Notion de escrita apenas para os recursos de perfil. Não exponha segredos em variáveis NEXT_PUBLIC. Não habilite logs de corpos de requisições, cookies, URLs assinadas nem parâmetros OAuth.

## Retenção e exclusão

O processamento diário remove sessões e códigos vencidos, tentativas expiradas, inscrições de push sem sessão e identificadores de repetição após 24 horas. O conteúdo de avisos e o destino de push saem da fila ao fim do processamento. A limpeza descarta metadados de entregas concluídas após sete dias do prazo registrado, exceto marcadores de alertas de frequência necessários para evitar duplicações.

A Presidência e a diretoria de RH devem revisar a necessidade de manter dados de frequência ao fim de cada ciclo. A administração deve revisar cadastros, tarefas, anexos e auditoria quando um integrante sair. Para cada pedido de exclusão, valide a identidade e o escopo, registre a decisão sem copiar os dados e trate separadamente Notion, Redis, Google Drive, planilhas, e-mails e backups. Preserve os registros institucionais ainda necessários. O desligamento revoga acesso e não apaga automaticamente o histórico institucional.

## Resposta a exposição

Revogue e substitua credenciais afetadas. Encerre sessões afetadas, restrinja o acesso à origem e confira os registros de uso. Para dados publicados no Git, determine em privado quais referências precisam de limpeza, coordene a atualização dos clones e solicite ao GitHub a remoção das referências em cache. Confirme o resultado e documente o incidente sem republicar o material.

## Capacidade e recuperação do LaIAMAP

A coleta de temporários ocorre nas duas rotinas de entregas. A manutenção tem janelas próprias às 03h35 e 05h10 UTC, com bloqueio por quatro minutos e uma segunda tentativa se a cópia do dia não tiver sido aceita. A fila da Agenda também verifica a capacidade a cada hora enquanto estiver ativa. As rotas de manutenção exigem o segredo do cron e o ambiente de produção. Não dispare as rotas reais para testar.

O limite de referência é de 500 mil comandos mensais, 10 GB mensais de tráfego e 250 MB armazenados. Atualize os limites no módulo de capacidade se o plano mudar. Os contadores acumulados de INFO são usados por diferença e podem divergir da fatura, inclusive em reinícios, na primeira instalação e na virada UTC. Períodos parciais acionam redução preventiva. Para métricas mensais oficiais, configure apenas no servidor LAIA_METRICS_ID, LAIA_METRICS_EMAIL e LAIA_METRICS_KEY para o banco da Liga, com permissão mínima de consulta. Não use o token de dados como chave administrativa. Sem acesso restrito, prefira a estimativa. Confira o painel do provedor se o relatório apontar dados incompletos.

A projeção extrapola o ritmo recente. Aos 60% há alerta. Aos 75%, 85% e 95% os intervalos do painel passam a pelo menos 2, 5 e 15 minutos. A Agenda pode aguardar 3, 5 e 15 minutos fora das reuniões já conhecidas. Uma reunião criada para começar imediatamente pode ser descoberta com atraso. Simulações novas param no nível essencial. Quando a estimativa de armazenamento alcança 95%, capas e anexos não essenciais são recusados. Justificativas de frequência permanecem disponíveis. O controle não substitui os limites do provedor nem garante disponibilidade diante de tráfego inesperado.

A Presidência recebe o relatório semanal, alertas e cópias cifradas na caixa institucional. A confirmação de envio indica aceitação pelo Gmail. Monitore também o espaço dessa caixa e a chegada da série completa. Não há exclusão automática de e-mails. A limpeza é restrita aos temporários e às simulações sem sessão válida e sem gravação há 14 dias. O inventário preserva possíveis órfãos institucionais e informa a contagem. Nunca remova anexos a partir dessa contagem.

### Cópias e restauração

A cópia abrange o estado do portal, anexos, blog e respostas e rascunhos do formulário vinculados à fonte configurada. Ela não substitui um backup de Notion, Google Drive, Gmail ou das configurações da Vercel. Sessões, assinaturas push, pedidos de acesso transitórios e simulações ficam de fora. O inventário exige estabilidade do estado durante a leitura. Os formulários têm armazenamento independente e não há transação global entre os serviços. Os limites por tentativa são 60 MB de valores, até metade da margem antes de 9,8 GB de tráfego e 60 páginas por prefixo. A rotina falha sem substituir cópias anteriores se ultrapassar esses limites. Planeje um destino maior antes de alcançá-los.

A chave é derivada por HKDF com sal aleatório e contexto exclusivo para AES-256-GCM. Preferir LAIA_BACKUP_SECRET aleatório de pelo menos 32 bytes, guardado separadamente em cofre institucional. Na ausência dele, a derivação usa SESSION_SECRET. Guarde a versão de cada segredo fora do Git e do Gmail antes de rotacionar. Perder a chave inviabiliza a recuperação. Nunca use segredos como argumentos da linha de comando.

1. Baixe as partes de uma mesma série para fora do repositório. Confira data, identificador, sequência e total. Não misture séries.
2. Em ambiente privado, forneça pelo ambiente a chave da data e execute com Node 22.17 ou superior. A validação padrão não grava nem envia dados.

   `node --experimental-strip-types scripts/recover-laia.mjs CAMINHO_PARTE_1 CAMINHO_PARTE_2`

3. Para um incidente confirmado, use um Redis Upstash novo, vazio e isolado. Configure LAIA_RESTORE_URL e LAIA_RESTORE_TOKEN apenas na sessão de recuperação. Execute o mesmo comando adicionando `--restore-empty` antes dos caminhos. O utilitário recusa banco ocupado, usa gravações condicionais e verifica cada leitura. O estado principal é gravado por último. Em caso de falha, não conecte o destino parcial.
4. Confira a data restaurada, vínculos, frequência, arquivos, pagamentos e entregas pendentes antes de redirecionar produção. Preserve as chaves originais necessárias às integrações. Reconcilie as alterações posteriores e os envios já feitos para evitar duplicidade. Após a troca, exija novo login e verifique as permissões e a retomada da Agenda.

### Validação local

Os testes de capacidade e manutenção usam dados fictícios, transporte Gmail simulado e uma fronteira Redis simulada. Cobrem limiares, projeções, reinício dos contadores, proteção das reuniões, inventário, concorrência, cópia autenticada, recusa de destino ocupado, alerta independente e repetição após falha. A primeira cópia real e as cotas oficiais devem ser conferidas após a ativação.
