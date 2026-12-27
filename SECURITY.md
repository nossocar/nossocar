# Segurança

Achou uma falha? Conte em particular, pelo botão **Report a vulnerability** da aba **Security** deste repositório. Não abra um aviso público: outra pessoa pode usar a falha antes de ela ser corrigida.

Diga onde está, como repetir e o que ela permite fazer. Não teste com muitos pedidos seguidos: o serviço é gratuito, e quem perde é quem precisa dele.

## Como o NossoCAR se protege

- **O dado é um arquivo público, não um banco.** Não há comando de banco montado com texto de quem consulta, e a API só lê.
- **Cada publicação é encadeada e carimbada.** Trocar um dia quebra todos os seguintes, e uma autoridade de fora assina a hora. Qualquer pessoa confere com `python -m nossocar verificar`.
- **Só a rotina escreve.** O leitor do Sicar atende apenas a rotina deste repositório, provada pela assinatura do GitHub. Não há senha guardada para isso.
- **Leitura estranha não vai ao ar.** Se muita coisa muda de uma vez, a publicação para e fica a versão anterior.
- **Texto de fora não vira programa.** As telas filtram, a política de segurança da página barra o que escapar, e [testes/seguranca.py](testes/seguranca.py) tenta furar as duas a cada mudança.
- **Não guardamos quem consulta.** Listas e carteiras não saem do aparelho.
