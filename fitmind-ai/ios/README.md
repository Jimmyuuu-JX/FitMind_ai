# FitMind iPhone app

SwiftUI 写的原生 app，和网页版共用同一个服务端与账号。为什么做、和网页版怎么分工见 `docs/ai-decisions.md` D65；界面规则见 `docs/UI_SPEC.md`，其中第 10 节只写 app 与网页版不同的地方。

## 装到自己的手机

需要 Xcode、`brew install xcodegen`，以及登录了 Apple ID 的 Xcode。

1. 建 `Config/Local.xcconfig`（不提交），写上自己的团队和包名：

   ```text
   DEVELOPMENT_TEAM = ABCDE12345
   FM_BUNDLE_ID = com.yourname.fitmind
   ```

2. 在本目录运行 `xcodegen`，打开 `FitMind.xcodeproj`。
3. 选 scheme「FitMind」和自己的手机，按运行。这个 scheme 连线上服务。

免费 Apple ID 签名的 app 7 天后打不开，连上电脑重新运行一次即可，手机上的数据不会丢。

## 开发

- scheme「FitMind Local」连 `http://localhost:3000` 的本机服务；换地址时给 `xcodebuild` 加 `FM_API_BASE_URL=…`。
- 测试：`xcodebuild test -project FitMind.xcodeproj -scheme "FitMind Local" -destination 'platform=iOS Simulator,name=iPhone 17 Pro'`
- 工程文件由 `project.yml` 生成，不提交；增删文件后重新运行 `xcodegen`。

## 目录

- `FitMind/Core/`：网络、登录、契约类型
- `FitMind/Session/`：准备、进行中和已存的训练：重量规则、存档、保存、修改、休息提醒、说话记录、锁屏按钮
- `FitMind/Today/`：今天该练什么
- `FitMind/Figure/`：动作图。每个动作的起止姿势和器械写在 `ExerciseMotions.swift`，键是动作的 `code`；服务端动作库加了动作要在这里补一条，`FigureTests` 会查漏
- `FitMind/Analysis/`：进展页的计算
- `FitMind/Coach/`：教练对话
- `FitMind/Profile/`：训练档案、身体数据和健康同意；其中的隐私政策版本由 `client/src/features/profile/ios-policy-version.test.ts` 与服务端比对
- `FitMind/Views/`：页面
- `FitMindWidgets/`：锁屏和灵动岛
- `Shared/`：app 和锁屏卡片共用；其中的颜色由 `client/src/theme/ios-palette.test.ts` 与网页版比对
