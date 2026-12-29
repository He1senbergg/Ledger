# 足迹地图的边界数据

地球上的底色表示到访过的国家或地区。城市采用当地可用的市界、地方行政区或统计区域。实际到访的景点也会点亮所属行政区，途经点不点亮。各地原始数据的年份不同，边界经过简化，仅供个人回忆使用。

## 绘制与核验

将省区面按共边简化后合并，裁切毗邻面，在万分之一度网格上重新构面。国界取相邻填色面的共有边，地区界和印巴停火线分层绘制。地形影像不参与归属判断。球面和展开图使用同一份线数据。提交前运行 `node --test tests/atlas-boundaries.test.cjs` 检查坐标命中和共边。图形经简化和接边处理，尚未按核准样图逐线验收或送审。

## 数据来源和许可

- 中国轮廓、省界、港澳轮廓及南海岛礁采用 [GMT 中文社区 CN-border](https://github.com/gmt-china/china-geospatial-data/tree/0214b4239c266f93e3a1273d7f2fad9a858012a5) 的 CN-border-La.gmt，南海断续线与东海有关线段取自 ten-dash-line.gmt。刘珠妹整理。引自全国地理信息资源目录服务系统 www.webmap.cn。[来源说明](https://docs.gmt-china.org/latest/dataset/CN-border/)标注仅供科研用途。礁滩以线表示，未将断续线内海域作为陆地填色。
- 台湾地区的 22 个县市采用[县市界线](https://data.gov.tw/dataset/7442)的[经纬度转换版](https://geo.maderaojen.me/datasets/tw-counties/releases/v1/2026-08-07.1/data.geojson)。內政部國土測繪中心 2025 直轄市、縣（市）界線（1140318）。此開放資料依[政府資料開放授權條款第1版](https://data.gov.tw/license)進行公眾釋出。地名转为简体，县市按共边重新构面，沿国别层海岸裁切，保留台北市、嘉义市等独立市界。
- 珠海市、佳木斯市和东沙岛补充轮廓取自 [China-GeoData](https://github.com/Supeset/China-GeoData/tree/5822c4c0a0bdfd73327f9454976c8661bfd6ad9f)（© 2025 圈集，[MIT 许可](../annual/china-geodata-license.txt)）。珠海按广东省范围裁切。中国城市匹配要求坐标落在行政区内，未覆盖的点保留国家底色。
- 其余国家及补充岛屿采用公共领域 [Natural Earth 1:10m](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) 的 admin_0_countries、admin_0_countries_chn 和 admin_0_disputed_areas。中国周边接边以外采用通用分区，科索沃、索马里兰和北塞浦路斯可分别点亮。补充钓鱼岛及附属岛屿、台澎金马及南海部分岛屿轮廓。底图来源见 [TERRAIN-SOURCES](../annual/TERRAIN-SOURCES.md)。
- 中国地级区域来自 [Revolutionary GIS 的 1∶400 万地州界数据](https://github.com/justinelliotmeyers/-1_400-)。原始数据由国家基础地理信息系统提供，[开放数据说明](https://revolutionarygis.wordpress.com/2017/04/11/china-shapefile-data/)。由北京 1954 兰伯特投影转为经纬度。港澳改用同一套省区面，邻接地市沿国界和港澳轮廓裁切。
- 美国采用 [U.S. Census Bureau 2024 Cartographic Boundary Files, Places, 1:500,000](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_place_500k.zip)，包含建制市和普查指定地区。
- 英格兰、苏格兰和威尔士采用 [UK-GeoJSON 地方行政区](https://github.com/martinjc/UK-GeoJSON)，伦敦各区合并。Contains Ordnance Survey, Office of National Statistics, National Records Scotland and LPS Intellectual Property data © Crown copyright and database right [2016]. [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) and OS OpenData Licence.

其余行政区采用 [geoBoundaries gbOpen](https://github.com/wmgeolab/geoBoundaries/tree/main/releaseData/gbOpen) 的简化数据。各图层沿用各自的授权，原始数据及元数据可按国家代码和层级查阅。参见 Runfola et al. (2020), [geoBoundaries](https://doi.org/10.1371/journal.pone.0231866)。

| 图层 | 数据提供方 | 许可 |
| --- | --- | --- |
| JPN ADM2 2017，东京合并 23 区 | © OpenStreetMap contributors, Wambacher | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |
| IRL ADM2 2015，都柏林合并市内选区 | Ordnance Survey Ireland | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| KOR ADM1 2021，VNM ADM1 2008，取部分直辖市 | Natural Earth, geoBoundaries, Wikipedia | 公共领域 |
| KOR ADM2、MYS ADM2 2020 | geoBoundaries, citypopulation.de | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| MYS ADM1，布城 | [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Wambacher | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| THA ADM2 2019、VNM ADM2 2020 | Royal Thai Survey Department, OCHA ROAP, Government of Viet Nam | [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/) |
| AUS ADM2 2022、NZL ADM2 2021 | Australian Bureau of Statistics, Stats NZ | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

## 文件格式

三个文件均为 gzip 压缩的 UTF-8 JSON，包含简化后的独立图层。坐标单位为万分之一度。几何记录依次为西、南、东、北边界值和轮廓数组，每条轮廓以经纬度交替排列。国家文件 countries.bin 按三字母代码索引。港澳台与内地共用 CHN 底色，城市独立点亮。KAI 和 KAP 只作克什米尔分区命中测试，地区内部不整面设色。IND_band 和 PAK_band 只供邻接色带绘制。districts.bin 按国家代码保存行政区列表，places-us.bin 保存美国地方列表。地方记录在几何记录之前另有名称字段。布城图层可通过 districts.bin 中的 MYS 列表第一项取得。

浏览器在本地匹配坐标，无需向外部地图服务提交地点。

## 高清地形补充

东南亚和西欧的地形来自 [NASA Earth Observatory Blue Marble, July 2004](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/)。将带地形和海深的原始经纬栅格分割为 2.5° 图块，保留每度 240 个采样点与一像素边沿，调色后按区域加载。地貌和海岸为历史影像，不能用于导航。沿用[地球底图的资料和版权说明](../annual/TERRAIN-SOURCES.md)。

- [B1](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x21600.B1.jpg) 和 [C1](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x21600.C1.jpg) 覆盖西欧部分地区。
- [D1](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x21600.D1.jpg) 和 [D2](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x21600.D2.jpg) 覆盖东南亚部分地区。
