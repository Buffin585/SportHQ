# Träningssajt – Johan

## Mål
En personlig webbsida om min träning, med data som hämtas automatiskt från Strava.
Jag är nybörjare på programmering och vill lära mig medan vi bygger.

## Hur du ska jobba med mig
- Föreslå en plan och vänta på mitt OK innan du skriver kod.
- Ta ett litet steg i taget och se till att varje steg fungerar innan nästa.
- Förklara kort och på svenska vad du gör och varför, utan onödig jargong.
- Föreslå en git-commit när ett steg fungerar.
- Lägg aldrig hemligheter (Strava client secret, tokens) i koden eller i git, bara i `.env` (lokalt) och GitHub Secrets.

## Teknikval (håll det enkelt)
- Sajt: Astro (statisk sajt), hostad gratis på Netlify eller GitHub Pages.
- Data: ett Node-skript som hämtar aktiviteter från Strava API och sparar dem som JSON i repot.
- Automatik: GitHub Actions kör skriptet varje dag, committar ny data och sajten byggs om.
- Ingen databas eller egen server i början.

## Färdplan
1. Hämta mina aktiviteter från Strava till `data/activities.json` (lokalt).
2. Enkel sida: mina senaste 10 löppass (datum, distans, tid, tempo) och total distans per vecka.
3. Publicera sajten.
4. Automatisk daglig synk via GitHub Actions.
5. Sedan: fler kategorier (trail/höjdmeter, puls, skor, personbästa, mål 2027).

## Enheter
Kilometer, min/km, svenska datumformat.
