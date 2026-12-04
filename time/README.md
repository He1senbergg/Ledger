# TimeLedger

工时账本，静态 GitHub Pages 网页。公开仓只含代码；私有仓 `He1senbergg/TimeLedger-Data` 的 `workhours.json` 是跨设备数据源。凭据永不入仓，网页通过 GitHub Contents API 同步，令牌默认保存在 sessionStorage，可选择记住。

## 计算

北京时间。默认周一至周五应出勤，每天600分钟；日期可改为休息或补班。按到岗至离岗计算，休息默认不扣；次日离岗须勾选。截止当天的应出勤天数含当天，未登记按0计，界面显示缺失数。休息日加班计入总时长。日均=完整记录累计分钟/截至当天应出勤天数。结余=累计分钟−应出勤天数×600。未来N天每天需max(0,ceil(600−结余/N))分钟；预测不含未来额外休息扣除。

## Hermes

先拉取最新私有仓，再读取 workhours.json；不能假设本地文件实时更新。按日期更新时必须保留其他日期、生成新UUID version和ISO updatedAt，遵循同日冲突检测。网页遇到同日双端修改会保留本地并停止同步，先导出JSON核对后人工处理。不要直接覆盖整份旧数据。

## 开发

`npm test` 验证计算。任意静态服务器均可运行，例如 `python -m http.server 8766`。手机访问 Pages 后在同步与数据填写仅限私有数据仓 Contents 读写权限的PAT。公共部署不包含数据、令牌或测试记录。
