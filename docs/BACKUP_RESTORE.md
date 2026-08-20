# Backup and Restore

Các lệnh dùng service name trong docker-compose.prod.yml. Backup chứa PII và phải
được mã hóa, giới hạn quyền đọc, có retention và audit log.

## MySQL backup

~~~bash
docker compose --env-file .env.pilot -f docker-compose.prod.yml exec -T mysql \
  sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers "$MYSQL_DATABASE"' \
  > vietticket-mysql.sql
~~~

Mã hóa file ngay bằng công cụ/KMS được phê duyệt và ghi checksum. Không đưa
password vào command history hoặc tên file.

## Redis backup

~~~bash
docker compose --env-file .env.pilot -f docker-compose.prod.yml exec -T redis \
  sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning BGSAVE'
docker compose --env-file .env.pilot -f docker-compose.prod.yml cp redis:/data/dump.rdb ./vietticket-redis.rdb
~~~

Redis là cache/queue, không phải nguồn sự thật cho payment hoặc ownership. Khi
snapshot queue không chắc chắn nhất quán, phục hồi MySQL trước và tái tạo job qua
outbox idempotent.

## Restore drill

1. Tạo stack/volume cô lập; không restore đè lên pilot đang chạy.
2. Kiểm tra checksum và giải mã backup trong vùng tạm bảo vệ.
3. Import MySQL:

   ~~~bash
   docker compose --env-file .env.restore -f docker-compose.prod.yml up -d mysql redis
   docker compose --env-file .env.restore -f docker-compose.prod.yml exec -T mysql \
     sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' < vietticket-mysql.sql
   ~~~

4. Chỉ phục hồi dump.rdb khi snapshot nhất quán; dừng Redis, copy vào volume cô
   lập rồi khởi động lại.
5. Đối chiếu order/payment/RTB/RTT/ticket, outbox pending/processing và tx hash với
   chain. Chạy smoke flow không ghi tiền thật.
6. Ghi RPO, RTO, checksum, người thực hiện và kết quả. Xóa an toàn plaintext tạm.
