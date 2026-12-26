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
