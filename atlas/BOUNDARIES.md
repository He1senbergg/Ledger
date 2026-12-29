# 足迹地图的边界数据

地球上的底色表示到访过的国家或地区。城市采用当地可用的市界、地方行政区或统计区域。实际到访的景点也会点亮所属行政区，途经点不点亮。各地原始数据的年份不同，边界经过简化，仅供个人回忆使用。

## 绘制与核验

保留 GMT 中国轮廓和省界。邻国在中国一侧沿已有共边接合。境外保留原始轮廓细节，坐标取整到万分之一度。国界从相邻填色面的共边提取，地区界和印巴停火线分层绘制。球面与展开图共用线数据。球面远景绘制国界时最多跳过四分之一像素内的细节，定位始终使用完整坐标。图形尚未按核准样图逐线验收或送审。

点亮统计按所选行程中匹配到的区域去重，排除途经和跨年借用的出发点。只有国家底色的地点不会增加城市数。没有命中区域的地点仍保留记录。拜科努尔按哈萨克斯坦统计，塞浦路斯缓冲区并入 CYP，北部 CYN 仍单独点亮。地图分区用于回放足迹。

运行 `node --test tests/atlas-boundaries.test.cjs` 验证到访点，再用安装了 Shapely 2.x 的 Python 运行 `python tests/atlas-geometry.py`。后者直接读取发布文件，检查每个面的有效性、两两相交面积和全部绘制共边。

## 数据来源和许可

- 中国轮廓、省界、港澳轮廓及南海岛礁采用 [GMT 中文社区 CN-border](https://github.com/gmt-china/china-geospatial-data/tree/0214b4239c266f93e3a1273d7f2fad9a858012a5) 的 CN-border-La.gmt，南海断续线与东海有关线段取自 ten-dash-line.gmt。刘珠妹整理。引自全国地理信息资源目录服务系统 www.webmap.cn。[来源说明](https://docs.gmt-china.org/latest/dataset/CN-border/)标注仅供科研用途。礁滩以线表示，未将断续线内海域作为陆地填色。
- 台湾地区的 22 个县市采用[县市界线](https://data.gov.tw/dataset/7442)的[经纬度转换版](https://geo.maderaojen.me/datasets/tw-counties/releases/v1/2026-08-07.1/data.geojson)。內政部國土測繪中心 2025 直轄市、縣（市）界線（1140318）。此開放資料依[政府資料開放授權條款第1版](https://data.gov.tw/license)進行公眾釋出。地名转为简体，县市按共边重新构面，沿国别层海岸裁切，保留台北市、嘉义市等独立市界。
- 珠海市、佳木斯市、东沙岛及地级市缺口的补充轮廓取自 [China-GeoData](https://github.com/Supeset/China-GeoData/tree/5822c4c0a0bdfd73327f9454976c8661bfd6ad9f)（© 2025 圈集，[MIT 许可](../annual/china-geodata-license.txt)）。珠海按广东省范围裁切。新增部分仅填补中国面内没有行政区覆盖的土地。陆上严格匹配，近海坐标仅在距岸不超过 0.002° 时允许匹配紧邻岸线的行政区。
- 日本与俄罗斯均从 Natural Earth 通用分区取面。部分境外国界按 [Large Scale International Boundaries v11.4](https://catalog.data.gov/dataset/large-scale-international-boundaries)（美国国务院，2025-02-24）相邻两侧共用同一条线重新构面，保留原交界端点。涉及美墨、美加东西两段、西班牙与法国、法国与比利时、德国与波兰、芬兰与瑞典、匈牙利与斯洛伐克、保加利亚与罗马尼亚、喀麦隆与乍得、毛里塔尼亚与塞内加尔、南非与莱索托，以及南美的阿根廷、巴西、玻利维亚、哥伦比亚、委内瑞拉、秘鲁和厄瓜多尔部分边界。
- 小岛补充使用 Natural Earth 1:10m Minor Islands 及 [Global Islands v3](https://resources.unep-wcmc.org/products/f98e179ec3f448e59dfe9bda248ff4b6)（USGS、Esri、UNEP-WCMC，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。提取独立岛面后统一坐标精度并合入国别层。
- 其余国家及补充岛屿采用公共领域 [Natural Earth 1:10m](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) 的 admin_0_countries、admin_0_countries_chn 和 admin_0_disputed_areas。中国周边接边以外采用通用分区，科索沃、索马里兰和北塞浦路斯可分别点亮。补充钓鱼岛及附属岛屿、台澎金马及南海部分岛屿轮廓。底图来源见 [TERRAIN-SOURCES](../annual/TERRAIN-SOURCES.md)。
- 中国地级区域来自 [Revolutionary GIS 的 1∶400 万地州界数据](https://github.com/justinelliotmeyers/-1_400-)。原始数据由国家基础地理信息系统提供，[开放数据说明](https://revolutionarygis.wordpress.com/2017/04/11/china-shapefile-data/)。由北京 1954 兰伯特投影转为经纬度。港澳改用同一套省区面，邻接地市沿国界和港澳轮廓裁切。
- 美国采用 [U.S. Census Bureau 2024 Cartographic Boundary Files, Places, 1:500,000](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_place_500k.zip)，包含建制市和普查指定地区。波多黎各、关岛、美属萨摩亚、美属维尔京群岛与北马里亚纳群岛从该文件查找城市，各自保留独立底色。印度洋领地使用澳大利亚地方数据，同样独立点亮。
- 英格兰、苏格兰和威尔士采用 [UK-GeoJSON 地方行政区](https://github.com/martinjc/UK-GeoJSON)，伦敦各区合并。Contains Ordnance Survey, Office of National Statistics, National Records Scotland and LPS Intellectual Property data © Crown copyright and database right [2016]. [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) and OS OpenData Licence.

其余行政区采用 [geoBoundaries gbOpen](https://github.com/wmgeolab/geoBoundaries/tree/main/releaseData/gbOpen) 的简化数据。各图层沿用各自的授权，原始数据及元数据可按国家代码和层级查阅。参见 Runfola et al. (2020), [geoBoundaries](https://doi.org/10.1371/journal.pone.0231866)。

| 图层 | 数据提供方 | 许可 |
| --- | --- | --- |
| GRC ADM0 2016、AUS ADM0 2021，补充岛面 | EuroGeoGraphics, Regional IM Working Group - Europe, Australian Bureau of Statistics | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| GBR ADM0 2021、IRL ADM0 2024，补充岛面 | Eurostat - European Commission, Ordnance Survey Ireland | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| PYF、NCL、MDV ADM0 2021，补充岛面 | Sentinel-2 10m Land Cover, IMB, geoBoundaries | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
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
