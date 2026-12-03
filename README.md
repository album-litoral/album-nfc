# Álbum NFC 🌊

Álbum de fotos que abre quando a pessoa encosta o chaveiro NFC no celular.

- Na **primeira vez**: a pessoa coloca **o lugar** e os **nomes** de quem estava na viagem e escolhe até **20 fotos**.
- Lugar e nomes podem ser editados depois no botão ✎ do álbum.
- Tema **claro/escuro** no botão 🌙/☀️ (começa seguindo o celular; no escuro a praia vira noite com lua).
- O sistema carrega, guarda e **começa a apresentação** (slideshow com fade e zoom suave).
- Nas **próximas vezes**: aparece **"Bem-vindos, Ana e João!"** e o botão **Relembrar**.
- As fotos ficam **guardadas no próprio celular** (IndexedDB do navegador). Nada vai pra servidor — você não paga armazenamento.
- Funciona sem internet depois da primeira abertura (bom pra praia).

## Publicar no GitHub Pages (grátis)

1. Crie uma conta em github.com e um repositório novo, por exemplo `album-nfc` (público).
2. Envie todos os arquivos desta pasta para o repositório (botão **Add file → Upload files**, arraste tudo, **Commit**).
3. No repositório: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
4. Em 1–2 minutos o site fica em: `https://SEU-USUARIO.github.io/album-nfc/`

## Gravar o link no chaveiro NFC

Use um app como **NFC Tools** (Android/iPhone): *Escrever → Adicionar registro → URL* e cole o link.

Dica: coloque o nome do lugar no link — ele já vem preenchido (a pessoa pode trocar), e cada link vira um álbum separado no mesmo celular:

```
https://SEU-USUARIO.github.io/album-nfc/?lugar=Ilhabela
https://SEU-USUARIO.github.io/album-nfc/?lugar=Ubatuba
```

(Use `%20` no lugar de espaço: `?lugar=Praia%20Grande`.)

Depois de gravar, você pode **travar (lock)** a tag no NFC Tools para ninguém regravar.

## Importante sobre "guardar no celular"

- As fotos ficam no **navegador** daquele celular. Se a pessoa limpar os dados do navegador, ou abrir em outro navegador/celular, o álbum não aparece lá.
- No **iPhone**, o Safari pode apagar dados de sites que ficam muitas semanas sem abrir. Por isso o app mostra a dica **"Adicionar à Tela de Início"** — instalado assim, os dados ficam protegidos.
- O botão **Salvar fotos** manda as fotos pra galeria do celular (cópia de segurança).

## Personalizar

No começo do `app.js`:

| Variável | O que faz |
|---|---|
| `MAX_FOTOS` | limite de fotos (20) |
| `TEMPO_SLIDE` | tempo de cada foto na apresentação (ms) |
| `LADO_MAX` / `QUALIDADE` | tamanho/qualidade com que a foto é guardada |

Cores ficam no topo do `style.css` (`--ocean`, `--coral`, `--sand`...).
