# PriMi: statiske filer servert av nginx. Spillet kjører i nettleseren; serveren gjør nesten ingenting.
FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY web/ /usr/share/nginx/html/
COPY modell/ /usr/share/nginx/html/modell/
COPY innhold/ /usr/share/nginx/html/innhold/
