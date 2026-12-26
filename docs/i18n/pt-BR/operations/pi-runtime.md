# Gerenciar o ambiente de execução do agente de IA

O administrador do sistema do ColTex gerencia o mecanismo de IA em **Serviços de IA → Motor do Pi**. A imagem do servidor inclui apenas o Pi 1.2.0, que funciona offline sem chave de verificação. As demais versões exigem uma chave pública confiável e um canal de distribuição assinado. As atualizações automáticas ficam desativadas por padrão. A página web não permite alterar a chave, o registro nem a URL do pacote.

## Trocar de versão

Pesquise pelo número da versão. O Pi 1.11.0 e o Pi 1.12.0 podem ser baixados sob demanda após a publicação no índice assinado. Ao selecionar uma versão, apenas o catálogo público de modelos é carregado. Examine as mudanças por provedor antes de confirmar. A comparação exclui endpoints personalizados, sem contatar provedores nem verificar permissões da conta. Se faltar um modelo configurado para o modo Auto, a troca será bloqueada.

Após a confirmação, o servidor baixa o pacote assinado se necessário. A escolha é mantida ao reiniciar. Você pode voltar offline à versão incluída ou à anterior em cache. Sem uma chave confiável, apenas a versão incluída funciona.

A troca de versão do Pi preserva as conversas salvas do Agent. Se um modelo não estiver mais disponível, escolha outro para continuar a conversa.

## Disponibilidade de atualizações

A versão exibida no npm pode ser mais recente que a atualização disponível para o seu servidor. O ColTex procura novas versões semanalmente. Os dois pacotes do Pi precisam ter pelo menos 24 horas e passar nos testes de compatibilidade antes da publicação no canal. Sua instância verifica o canal assinado de forma independente. Para atualizações externas, o servidor precisa de acesso ao GHCR e aos servidores de download dele. As imagens oficiais do servidor incluem a chave de verificação. Não é necessário um gerenciador de pacotes nem o socket do Docker. Consulte o processo de publicação em [Distribuição do ambiente de execução do Pi](../../../develop/pi-distribution.md).

## Atualizações automáticas e recuperação

Ao ativar as atualizações automáticas, a primeira verificação é agendada para cinco segundos depois. Ao reiniciar uma instância em que elas já estavam ativas, a verificação ocorre após um minuto. As seguintes ocorrem 12 horas após a conclusão da anterior. Só são instaladas versões compatíveis mais recentes que a atual. Tanto as instalações externas manuais quanto as automáticas verificam a assinatura, o tamanho e o hash do arquivo, iniciam um processo de trabalho isolado e verificam seu funcionamento offline com uma resposta simulada antes da troca. O processo anterior conclui as solicitações em andamento. Se a candidata falhar, o mecanismo atual permanece em uso. Escolher uma versão mais antiga, a anterior ou a incluída desativa as atualizações automáticas.

O estado da implantação e os arquivos das versões ativa e anterior ficam em `DATA_DIR/cache/pi`, fora dos backups dos projetos. O servidor começa a escutar antes de restaurar o ambiente de execução salvo. Ao reiniciar, descarta arquivos temporários e verifica novamente o arquivo da versão. Se a restauração falhar ou o processo de trabalho ativo terminar inesperadamente, o ColTex usa a versão incluída e pausa as atualizações automáticas. Para forçar o retorno à versão padrão, pare o servidor, mova `DATA_DIR/cache/pi/state.json` para outro local e reinicie. Não exclua os dados dos projetos.

<!-- source-sha256: e02848eade62e8c639e449c799578f43171ed15ca0064554c215af035374436f -->
