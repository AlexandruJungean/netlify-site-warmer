# netlify-site-warmer

Funcție programată Netlify care, la fiecare 4 minute, accesează căile din `WARM_PATHS`, ca funcțiile din spatele
lor să rămână pornite și primul vizitator să nu aștepte un cold start.

## Cum funcționează

1. Citește lista de site-uri și căi din variabila `WARM_PATHS`. Doar acestea primesc ping.
2. Face câte o cerere pe fiecare cale listată, peste https.
3. Scrie în log statusul, cine a răspuns și durata fiecărui răspuns.

Nu folosește API-ul Netlify și nu are nevoie de niciun token. Nu se autentifică nicăieri, nu trimite date de
acces și nu deschide linkurile din pagini. Fiecare cerere are un parametru unic (`?warm=…`), ca răspunsul să nu
vină din cache-ul CDN.

## WARM_PATHS

Obiect JSON: domeniu → cale, sau domeniu → listă de căi.

```json
{
  "app.example.com": "/api/health",
  "shop.example.com": "/api/auth/session",
  "example.com": ["/.netlify/functions/contact", "/.netlify/functions/newsletter"]
}
```

- Cheia este doar domeniul, fără `https://`. Calea începe cu `/`.
- Intrările greșite sunt sărite și apar în log; dacă variabila lipsește sau nu e JSON valid, nu se face nicio
  cerere.
- Un site Next.js are o singură funcție server pentru toate paginile: o cale ajunge. Funcțiile Netlify clasice
  (`netlify/functions/*`) sunt instanțe separate: pune câte o cale pentru fiecare funcție pe care o vrei pornită.

## Ce cale să alegi

Paginile statice (de exemplu un `/login` prerandat) vin din cache-ul durabil sau edge al Netlify și nu pornesc
funcția site-ului, nici cu parametrul unic. Alege căi care ajung la funcție, de exemplu o rută API. Un 404 sau
405 generat de funcția site-ului este tot un ping reușit. Nu folosi căi care fac ceva la un GET (trimit email,
scriu date) și nici funcții care acceptă doar POST: Netlify nu le pornește la un GET.

Fiecare rând din log spune cine a răspuns, după antetul `cache-status`:

- `CACHE (funcția nu a fost atinsă)`: antetul conține `"Netlify Durable"; hit` sau `"Netlify Edge"; hit`; alege altă cale.
- `funcție`: antetul există și nu arată un hit în cache.
- `necunoscut (posibil middleware)`: antetul lipsește.

Exemplu: `https://app.example.com/api/health -> 404 funcție in 350 ms`

## Variabile de mediu

| Variabilă | Obligatorie | Rol |
| --- | --- | --- |
| `WARM_PATHS` | da | Site-urile și căile de cerut (vezi mai sus) |

## Instalare

1. Netlify → Add new project → Import an existing project → GitHub → acest repository. Setările de build vin din `netlify.toml`.
2. În proiect: Project configuration → Environment variables → `WARM_PATHS` cu căile alese.
3. Deploys → Trigger deploy, apoi Logs → Functions → `warm-sites` → Run now și verifică logul.

## Interval

Programarea este `*/4 * * * *` (UTC). Cron lucrează în minute întregi, deci intervalele posibile sunt 4 sau 5 minute,
nu 4 minute și 50 de secunde. O instanță nefolosită poate fi oprită după aproximativ 5 minute, de aceea 4.

## Limite

- Ține pornită de obicei o singură instanță pe funcție; Netlify înlocuiește uneori instanțele, iar la trafic
  simultan sau după un deploy pot apărea cold start-uri.
- Funcțiile programate sunt oprite după 30 de secunde; fiecare cale are 20 de secunde să răspundă.
- Fiecare ping consumă compute pe site-ul țintă: listează doar site-urile la care contează pornirea rapidă.

## Licență

[MIT](LICENSE). Poți folosi, modifica și redistribui codul, inclusiv comercial, cu condiția să păstrezi nota de
copyright din `LICENSE`, care îl menționează pe autor (Alexandru Jungean) și acest repository.
