-- Agrega columna opcional postal_code a la tabla suppliers para Glosa de Pedimento (Anexo 22 / Art. 151 VI LA)
ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS postal_code text;

-- Actualiza las direcciones oficiales completas y códigos postales de los fabricantes registrados en la base de datos
UPDATE public.suppliers
SET
  company_name = 'GUANGDONG FREEMAN OUTDOOR CO., LTD.',
  tax_id = COALESCE(NULLIF(tax_id, ''), '91441900684402018R'),
  postal_code = '523181',
  address = 'Building 2, Xiaohe Science Park, No.24, Daxin East Road, Daojiao Town, Dongguan, Guangdong, China. 523181'
WHERE type = 'manufacturer'
  AND (
    UPPER(COALESCE(short_name, '')) LIKE '%FREEMAN%'
    OR UPPER(COALESCE(company_name, '')) LIKE '%FREEMAN%'
  );

UPDATE public.suppliers
SET
  company_name = 'HUZHOU SHINAIER FURNISHING CO., LTD.',
  tax_id = COALESCE(NULLIF(tax_id, ''), '91330502MA28C9083E'),
  postal_code = '313000',
  address = 'NO.11 LINGANG RD., DAIXI TOWN, WUXING DISTRICT, HUZHOU CITY, ZHEJIANG, 313000 CHINA'
WHERE type = 'manufacturer'
  AND (
    UPPER(COALESCE(short_name, '')) LIKE '%SHINAIER%'
    OR UPPER(COALESCE(company_name, '')) LIKE '%SHINAIER%'
  );

UPDATE public.suppliers
SET
  postal_code = '276000',
  address = '2-1602, BUILDING 3, LANGRUNYUAN, INTERSECTION OF YIMENG ROAD AND SHANGHAI ROAD, LANSHAN DISTRICT, LINYI CITY, SHANDONG, 276000 CHINA'
WHERE type = 'manufacturer'
  AND (
    UPPER(COALESCE(short_name, '')) LIKE '%CONSMOS%'
    OR UPPER(COALESCE(company_name, '')) LIKE '%CONSMOS%'
  );

UPDATE public.suppliers
SET
  postal_code = '528300',
  address = 'Room.16, Ground Floor, No. 18, Xinyue Road, Wusha Community, Daliang Street, Shunde District, Foshan City, Guangdong Province, 528300 China'
WHERE type = 'manufacturer'
  AND (
    UPPER(COALESCE(short_name, '')) LIKE '%ZHONGHUI%'
    OR UPPER(COALESCE(company_name, '')) LIKE '%ZHONGHUI%'
  );
