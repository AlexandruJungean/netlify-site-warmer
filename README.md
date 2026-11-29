# netlify-site-warmer

Funcție programată Netlify care, la fiecare 4 minute, accesează o pagină pe fiecare site din cont, ca
funcțiile lor să rămână pornite și primul vizitator să nu aștepte un cold start.

## Cum funcționează

1. Cere lista site-urilor din cont prin API-ul Netlify (proiectele noi sunt incluse automat).
2. Pe fiecare site face o singură cerere: la prima pagină sau la calea din variabila `WARM_PATHS`.
3. Scrie în log statusul, cine a răspuns și durata fiecărui răspuns.

Nu se autentifică nicăieri, nu păstrează date de acces ale site-urilor și nu deschide linkurile din pagini.
Fiecare cerere are un parametru unic (`?warm=…`), ca răspunsul să nu vină din cache-ul CDN.

## Ce cale să alegi

Paginile statice (de exemplu un `/login` prerandat) vin din cache-ul durabil sau edge al Netlify și nu pornesc
funcția site-ului, nici cu parametrul unic. Pune în `WARM_PATHS` căi care ajung la funcție, de exemplu o rută
API. Un 404 generat de funcția site-ului este tot un ping reușit, așa că nu se mai cere altă pagină în loc.

```json
{"crm.ymiyba.com":"/api/auth/session","xclipping.ro":"/api/health","facturare.alexjungean.com":"/api/health"}
```

Fiecare rând din log spune cine a răspuns, după antetul `cache-status`:

- `CACHE (funcția nu a fost atinsă)`: antetul conține `"Netlify Durable"; hit` sau `"Netlify Edge"; hit`; alege altă cale.
- `funcție`: antetul există și nu arată un hit în cache.
- `necunoscut (posibil middleware)`: antetul lipsește.

Exemplu: `https://xclipping.ro/api/health -> 404 funcție in 350 ms`

## Variabile de mediu

| Variabilă | Obligatorie | Rol |
| --- | --- | --- |
| `NETLIFY_API_TOKEN` | da | Personal access token Netlify, folosit doar pentru a lista site-urile |
| `WARM_PATHS` | nu | JSON cu calea de cerut pe fiecare site: `{"exemplu.ro":"/api/health"}` |
| `WARM_EXCLUDE` | nu | Site-uri de sărit, separate prin virgulă |
| `WARM_PATH` | nu | Calea implicită (altfel `/`) |

## Instalare

1. Netlify → Add new project → Import an existing project → GitHub → acest repository. Setările de build vin din `netlify.toml`.
2. Netlify → User settings → Applications → Personal access tokens → New access token.
3. În proiect: Project configuration → Environment variables → `NETLIFY_API_TOKEN` = tokenul.
4. Opțional, `WARM_PATHS` cu căile alese (vezi mai sus).
5. Deploys → Trigger deploy, apoi Logs → Functions → `warm-sites` → Run now și verifică logul.

## Interval

Programarea este `*/4 * * * *` (UTC). Cron lucrează în minute întregi, deci intervalele posibile sunt 4 sau 5 minute,
nu 4 minute și 50 de secunde. O instanță nefolosită poate fi oprită după aproximativ 5 minute, de aceea 4.

## Limite

- Ține pornită o singură instanță pe site; la trafic simultan sau după un deploy pot apărea cold start-uri.
- Funcțiile programate sunt oprite după 30 de secunde; fiecare site are 20 de secunde să răspundă.
- Tokenul dă acces la tot contul Netlify: ține-l doar în variabilele acestui proiect.
