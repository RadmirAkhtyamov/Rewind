import fs from "node:fs";
import path from "node:path";
import {
  dialogHeight,
  dialogWidth,
  installerBackground,
  installerThemes,
} from "./installer-art.mjs";

const copy = {
  Start: ["Start", "Старт"],
  Installing: ["Installing", "Установка"],
  Finish: ["Finish", "Завершение"],
  StartTitle: ["Install Rewind", "Установить Rewind"],
  UpdateTitle: ["Update Rewind", "Обновить Rewind"],
  StartBody: ["For your Windows account.", "Для текущего пользователя."],
  StartMore: [
    "No administrator rights or internet connection required.",
    "Права администратора и интернет не нужны.",
  ],
  UpdateBody: [
    "Close Rewind before updating.",
    "Закройте Rewind перед обновлением.",
  ],
  UpdateMore: [
    "Your profile and project history are kept.",
    "Профиль и история проектов сохранятся.",
  ],
  Location: ["Install location", "Папка установки"],
  Size: ["About 410 MiB", "Около 410 МиБ"],
  Install: ["Install", "Установить"],
  Update: ["Update", "Обновить"],
  Cancel: ["Cancel", "Отмена"],
  InstallingTitle: ["Installing Rewind", "Устанавливаем Rewind"],
  InstallingBody: [
    "The app will appear in the Start menu after installation.",
    "После установки приложение появится в меню «Пуск».",
  ],
  Progress: ["Installation progress", "Ход установки"],
  FinishTitle: ["Rewind is installed", "Rewind установлен"],
  FinishBody: [
    "Open the app and add the folder for your first project.",
    "Откройте Rewind и добавьте папку проекта.",
  ],
  UpdatedTitle: ["Rewind is updated", "Rewind обновлён"],
  UpdatedBody: [
    "Open Rewind to continue working with your projects.",
    "Откройте Rewind, чтобы продолжить работу с проектами.",
  ],
  ReinstalledBody: [
    "Open Rewind from here or from the Start menu.",
    "Откройте Rewind здесь или через меню «Пуск».",
  ],
  Open: ["Open Rewind", "Открыть Rewind"],
  Close: ["Close", "Закрыть"],
  Light: ["Light", "Светлая"],
  Dark: ["Dark", "Тёмная"],
  CancelBody: [
    "Do you want to stop Rewind Setup?",
    "Вы хотите остановить установку Rewind?",
  ],
  Continue: ["Continue setup", "Продолжить"],
  Cancelled: ["Setup was cancelled.", "Установка отменена."],
  AdminDone: [
    "Administrative setup is complete.",
    "Административная установка завершена.",
  ],
};
const xml = (value) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
const property = (key) => "ArkUi" + key;
const ref = (key) => "[" + property(key) + "]";
const entries = Object.entries(copy);
const light = 'ARKUITHEME = "light"';
const themes = [
  { name: "Dark", condition: "NOT (" + light + ")" },
  { name: "Light", condition: light },
];
const russian = 'ARKUILANG = "ru" OR (NOT ARKUILANG AND UserLanguageID = 1049)';
const updateDetected = "WIX_UPGRADE_DETECTED AND NOT Installed";
const freshInstall = "NOT (" + updateDetected + ")";
const title = "Rewind [ProductVersion]";
const stageIds = ["ArkWelcome", "ArkProgress", "ArkFinish"];

function condition(action, value) {
  return '<Condition Action="' + action + '">' + xml(value) + "</Condition>";
}

function style(id, face, size, color, bold = false) {
  const [red, green, blue] = Buffer.from(color.slice(1), "hex");
  return (
    '<TextStyle Id="' +
    id +
    '" FaceName="' +
    face +
    '" Size="' +
    size +
    '" Red="' +
    red +
    '" Green="' +
    green +
    '" Blue="' +
    blue +
    '"' +
    (bold ? ' Bold="yes"' : "") +
    "/>"
  );
}

function artStyle({ name }) {
  const colors = installerThemes[name];
  return [
    style(name + "Brand", "Segoe UI", 13, colors.text, true),
    style(name + "Title", "Segoe UI", 17, colors.text, true),
    style(name + "Body", "Segoe UI", 10, colors.dim),
    style(name + "Label", "Segoe UI", 9, colors.dim),
    style(name + "Current", "Segoe UI", 9, colors.text, true),
    style(name + "Code", "Consolas", 9, colors.text),
  ].join("\n");
}

function place(x, y, width, height) {
  return (
    ' X="' + x + '" Y="' + y + '" Width="' + width + '" Height="' + height + '"'
  );
}

function text(id, value, kind, x, y, width, height, when = "") {
  return themes
    .map(
      ({ name, condition: themeCondition }) =>
        '<Control Id="' +
        id +
        name +
        '" Type="Text"' +
        place(x, y, width, height) +
        ' Transparent="yes" TabSkip="no" NoPrefix="yes" Hidden="yes" Text="{\\' +
        name +
        kind +
        "}" +
        xml(value) +
        '">' +
        condition(
          "show",
          when ? "(" + themeCondition + ") AND (" + when + ")" : themeCondition,
        ) +
        "</Control>",
    )
    .join("\n");
}

function publish(event, value, order, when = "1") {
  return (
    "<Publish " +
    event +
    ' Value="' +
    xml(value) +
    '" Order="' +
    order +
    '">' +
    xml(when) +
    "</Publish>"
  );
}

function button(id, value, x, y, width, { flags = "", when, events }) {
  return (
    '<Control Id="' +
    id +
    '" Type="PushButton"' +
    place(x, y, width, 20) +
    ' Text="' +
    xml(value) +
    '"' +
    flags +
    (when ? ' Hidden="yes"' : "") +
    ">" +
    (when ? condition("show", when) : "") +
    events.join("\n") +
    "</Control>"
  );
}

const end = (value, order = 1) => publish('Event="EndDialog"', value, order);
const reopen = (target, order) => publish('Event="NewDialog"', target, order);
const background = (stage) => "ArkUiBackground" + stage;

function languageButton(language, column, x, target) {
  return button("Language" + language, language.toUpperCase(), x, 8, 24, {
    events: [
      publish('Property="ARKUILANG"', language, 1),
      ...entries.map(([key, strings], index) =>
        publish('Property="' + property(key) + '"', strings[column], index + 2),
      ),
      reopen(target, entries.length + 2),
    ],
  });
}

function themeButton(name, when, target) {
  return button("Theme" + name, ref(name), 382, 8, 60, {
    when,
    events: [
      publish('Property="ARKUITHEME"', name.toLowerCase(), 1),
      ...stageIds.map((_, stage) =>
        publish(
          'Property="' + background(stage) + '"',
          "ArkArt" + name + stage,
          stage + 2,
        ),
      ),
      reopen(target, stageIds.length + 2),
    ],
  });
}

function stageFrame(stage) {
  const artwork =
    '<Control Id="Background" Type="Bitmap" TabSkip="no" Disabled="yes"' +
    place(0, 0, dialogWidth, dialogHeight) +
    ' Text="[' +
    background(stage) +
    ']"/>';
  return [
    artwork,
    text("Wordmark", "Rewind", "Brand", 37, 10, 102, 20),
    text(
      "Build",
      "[ProductVersion]  /  Windows x64",
      "Label",
      148,
      13,
      135,
      14,
    ),
    ...["Start", "Installing", "Finish"].map((key, index) =>
      text(
        "Step" + index,
        ref(key),
        stage === index ? "Current" : "Label",
        34,
        57 + 24 * index,
        65,
        16,
      ),
    ),
  ].join("\n");
}

function dialog(id, stage, children, flags = "") {
  return (
    '<Dialog Id="' +
    id +
    '" Width="' +
    dialogWidth +
    '" Height="' +
    dialogHeight +
    '" Title="' +
    title +
    '"' +
    flags +
    ">\n" +
    stageFrame(stage) +
    "\n" +
    children.join("\n") +
    "\n</Dialog>"
  );
}

function intro(id, target) {
  const install = [
    publish('Event="ReinstallMode"', "amus", 1, "Installed"),
    publish('Event="Reinstall"', "ALL", 2, "Installed"),
    end("Return", 3),
  ];
  return dialog(id, 0, [
    text(
      "InstallHeading",
      ref("StartTitle"),
      "Title",
      126,
      83,
      311,
      24,
      freshInstall,
    ),
    text(
      "UpdateHeading",
      ref("UpdateTitle"),
      "Title",
      126,
      83,
      311,
      24,
      updateDetected,
    ),
    text(
      "InstallDescription",
      ref("StartBody"),
      "Body",
      126,
      109,
      307,
      13,
      freshInstall,
    ),
    text(
      "InstallMore",
      ref("StartMore"),
      "Body",
      126,
      122,
      307,
      14,
      freshInstall,
    ),
    text(
      "UpdateDescription",
      ref("UpdateBody"),
      "Body",
      126,
      109,
      307,
      13,
      updateDetected,
    ),
    text(
      "UpdateMore",
      ref("UpdateMore"),
      "Body",
      126,
      122,
      307,
      14,
      updateDetected,
    ),
    text("LocationLabel", ref("Location"), "Label", 135, 144, 148, 12),
    text("LocationPath", "%LOCALAPPDATA%\\Rewind", "Code", 135, 158, 220, 14),
    text("InstallSize", ref("Size"), "Label", 351, 150, 79, 16),
    button("Cancel", ref("Cancel"), 294, 203, 54, {
      flags: ' Cancel="yes"',
      events: [end("Exit")],
    }),
    button("Install", ref("Install"), 355, 203, 82, {
      flags: ' Default="yes"',
      when: freshInstall,
      events: install,
    }),
    button("Update", ref("Update"), 355, 203, 82, {
      when: updateDetected,
      events: install,
    }).replace(
      "</Control>",
      condition("default", updateDetected) + "</Control>",
    ),
    languageButton("ru", 1, 325, target),
    languageButton("en", 0, 353, target),
    themeButton("Light", "NOT (" + light + ")", target),
    themeButton("Dark", light, target),
  ]);
}

function progress() {
  return dialog(
    "ArkProgress",
    1,
    [
      text(
        "ProgressHeading",
        ref("InstallingTitle"),
        "Title",
        126,
        83,
        311,
        24,
      ),
      text(
        "ProgressDescription",
        ref("InstallingBody"),
        "Body",
        126,
        109,
        307,
        27,
      ),
      text("ProgressLabel", ref("Progress"), "Label", 126, 142, 309, 16),
      '<Control Id="ProgressBar" Type="ProgressBar"' +
        place(126, 160, 311, 9) +
        ' Text="Progress"><Subscribe Event="SetProgress" Attribute="Progress"/></Control>',
      button("Cancel", ref("Cancel"), 366, 203, 71, {
        flags: ' Cancel="yes"',
        events: [publish('Event="SpawnDialog"', "ArkCancelConfirm", 1)],
      }),
    ],
    ' Modeless="yes"',
  );
}

function finish(executableFile) {
  return dialog("ArkFinish", 2, [
    text(
      "FinishHeading",
      ref("FinishTitle"),
      "Title",
      126,
      83,
      311,
      24,
      freshInstall,
    ),
    text(
      "FinishDescription",
      ref("FinishBody"),
      "Body",
      126,
      109,
      307,
      27,
      "NOT WIX_UPGRADE_DETECTED AND NOT Installed",
    ),
    text(
      "UpdatedHeading",
      ref("UpdatedTitle"),
      "Title",
      126,
      83,
      311,
      24,
      updateDetected,
    ),
    text(
      "UpdatedDescription",
      ref("UpdatedBody"),
      "Body",
      126,
      109,
      307,
      27,
      updateDetected,
    ),
    text(
      "ReinstalledDescription",
      ref("ReinstalledBody"),
      "Body",
      126,
      109,
      307,
      27,
      "Installed",
    ),
    button("Close", ref("Close"), 259, 203, 57, {
      flags: ' Cancel="yes"',
      events: [end("Return")],
    }),
    button("Open", ref("Open"), 322, 203, 115, {
      flags: ' Default="yes"',
      events: [
        publish('Event="MsiLaunchApp"', "[#" + executableFile + "]", 1),
        end("Return", 2),
      ],
    }),
  ]);
}

function cancellation() {
  return (
    '<Dialog Id="ArkCancelConfirm" Width="270" Height="93" Title="' +
    title +
    '" KeepModeless="yes">' +
    '<Control Id="Question" Type="Text"' +
    place(15, 15, 240, 24) +
    ' Text="' +
    ref("CancelBody") +
    '"/>' +
    button("Continue", ref("Continue"), 84, 57, 91, {
      flags: ' Default="yes" Cancel="yes"',
      events: [end("Return")],
    }) +
    button("Stop", ref("Cancel"), 182, 57, 72, { events: [end("Exit")] }) +
    "</Dialog>"
  );
}

function messageDialog(id, message) {
  return (
    '<Dialog Id="' +
    id +
    '" Width="270" Height="93" Title="' +
    title +
    '">' +
    '<Control Id="Message" Type="Text"' +
    place(15, 15, 240, 24) +
    ' Text="' +
    ref(message) +
    '"/>' +
    button("Close", ref("Close"), 182, 57, 72, {
      flags: ' Default="yes" Cancel="yes"',
      events: [end("Return")],
    }) +
    "</Dialog>"
  );
}

export function writeInstallerUi(work, executableFile, legacy = false) {
  const assets = [];
  for (const { name } of themes) {
    for (let stage = 0; stage < stageIds.length; stage++) {
      const id = "ArkArt" + name + stage;
      const filename = id + ".png";
      fs.writeFileSync(
        path.join(work, filename),
        installerBackground(installerThemes[name], stage, legacy),
      );
      assets.push('<Binary Id="' + id + '" SourceFile="' + filename + '"/>');
    }
  }
  const localized = entries.map(
    ([key, [en, ru]]) =>
      '<Property Id="' +
      property(key) +
      '" Value="' +
      xml(en) +
      '"/>\n' +
      '<SetProperty Id="' +
      property(key) +
      '" Value="' +
      xml(ru) +
      '" After="MigrateFeatureStates" Sequence="ui">' +
      xml(russian) +
      "</SetProperty>",
  );
  const source = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs"><Fragment>',
    ...assets,
    ...localized,
    ...stageIds.flatMap((_, stage) => [
      '<Property Id="' +
        background(stage) +
        '" Value="ArkArtDark' +
        stage +
        '"/>',
      '<SetProperty Id="' +
        background(stage) +
        '" Value="ArkArtLight' +
        stage +
        '" After="MigrateFeatureStates" Sequence="ui">' +
        xml(light) +
        "</SetProperty>",
    ]),
    '<Property Id="ARKBRANDEDUI" Value="1"/>',
    '<UI Id="ArkInstallerUI">',
    '<UIRef Id="WixUI_Common"/>',
    '<Property Id="DefaultUIFont" Value="WixUI_Font_Normal"/>',
    '<TextStyle Id="WixUI_Font_Normal" FaceName="Segoe UI" Size="9"/>',
    '<TextStyle Id="WixUI_Font_Bigger" FaceName="Segoe UI" Size="12"/>',
    '<TextStyle Id="WixUI_Font_Title" FaceName="Segoe UI" Size="9" Bold="yes"/>',
    ...themes.map(artStyle),
    '<DialogRef Id="ErrorDlg"/><DialogRef Id="FatalError"/>',
    '<DialogRef Id="FilesInUse"/><DialogRef Id="MsiRMFilesInUse"/>',
    intro("ArkWelcome", "ArkWelcomeReopen"),
    intro("ArkWelcomeReopen", "ArkWelcome"),
    progress(),
    finish(executableFile),
    cancellation(),
    messageDialog("ArkCancelled", "Cancelled"),
    messageDialog("ArkAdminDone", "AdminDone"),
    "<InstallUISequence>",
    '<Show Dialog="ArkWelcome" Sequence="1280">NOT REMOVE</Show>',
    '<Show Dialog="ArkProgress" Before="ExecuteAction">NOT REMOVE</Show>',
    '<Show Dialog="ArkFinish" OnExit="success">NOT REMOVE</Show>',
    '<Show Dialog="FatalError" OnExit="error"/>',
    '<Show Dialog="ArkCancelled" OnExit="cancel"/>',
    "</InstallUISequence>",
    '<AdminUISequence><Show Dialog="ArkCancelled" OnExit="cancel"/>',
    '<Show Dialog="ArkAdminDone" OnExit="success"/></AdminUISequence>',
    "</UI></Fragment></Wix>",
  ];
  const contents = source.join("\n");
  fs.writeFileSync(
    path.join(work, "installer-ui.wxs"),
    legacy ? contents.replaceAll("Rewind", "ARK-Rewind") : contents,
  );
}
