import json
import sys
from pathlib import Path

from PySide6.QtCore import QSettings, QUrl, QUrlQuery, Qt
from PySide6.QtGui import QAction, QIcon, QKeySequence
from PySide6.QtWidgets import (QApplication, QComboBox, QDialog, QFileDialog,
                               QFormLayout, QLineEdit, QMainWindow, QTabWidget,
                               QToolBar)
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView

ASSETS = Path(__file__).resolve().parent / "assets"
HOME_PAGE = QUrl.fromLocalFile(str(ASSETS / "home.html"))
ENGINES = {"Яндекс": ("https://yandex.ru/search/", "text"),
           "Google": ("https://www.google.com/search", "q")}


def destination(text, engine):
    text = text.strip()
    url = QUrl.fromUserInput(text)
    if (" " not in text and url.scheme() in ("https", "http")
            and ("://" in text or "." in url.host() or url.host() == "localhost")):
        return url
    address, key = ENGINES[engine]
    query = QUrlQuery()
    query.addQueryItem(key, str(QUrl.toPercentEncoding(text), "ascii"))
    url = QUrl(address)
    url.setQuery(query)
    return url


class Browser(QMainWindow):
    def __init__(self):
        super().__init__()
        self.settings = QSettings("Kivox", "Browser")
        self.profile = QWebEngineProfile("Kivox", self)
        self.profile.settings().setAttribute(QWebEngineSettings.LocalContentCanAccessFileUrls, False)
        self.profile.downloadRequested.connect(self.download)
        self.tabs = QTabWidget()
        self.tabs.setTabsClosable(True)
        self.tabs.setMovable(True)
        self.tabs.tabCloseRequested.connect(self.close_tab)
        self.tabs.currentChanged.connect(self.sync)
        self.setCentralWidget(self.tabs)
        bar = QToolBar("Навигация")
        bar.setMovable(False)
        self.addToolBar(bar)
        for label, tip, callback, shortcut in [
                ("←", "Назад", lambda: self.current().back(), "Alt+Left"),
                ("→", "Вперёд", lambda: self.current().forward(), "Alt+Right"),
                ("↻", "Обновить", lambda: self.current().reload(), "Ctrl+R"),
                ("⌂", "Стартовая страница", lambda: self.current().setUrl(HOME_PAGE), "Alt+Home")]:
            action = bar.addAction(label)
            action.setToolTip(tip)
            action.setShortcut(QKeySequence(shortcut))
            action.triggered.connect(callback)
        self.address = QLineEdit()
        self.address.setPlaceholderText("Поиск или адрес сайта")
        self.address.returnPressed.connect(self.navigate)
        bar.addWidget(self.address)
        new = bar.addAction("＋")
        new.setToolTip("Новая вкладка")
        new.setShortcut(QKeySequence.StandardKey.AddTab)
        new.triggered.connect(lambda: self.add_tab())
        bar.addAction("Настройки").triggered.connect(self.customize)
        for key, callback in [("Ctrl+L", self.focus_address),
                              ("Ctrl+W", lambda: self.close_tab(self.tabs.currentIndex()))]:
            action = QAction(self)
            action.setShortcut(key)
            action.triggered.connect(callback)
            self.addAction(action)
        self.resize(1180, 780)
        self.add_tab()

    def current(self):
        return self.tabs.currentWidget()

    def focus_address(self):
        self.address.setFocus()
        self.address.selectAll()

    def navigate(self):
        if self.address.text().strip():
            self.current().setUrl(destination(self.address.text(), self.preferences()["engine"]))

    def preferences(self):
        defaults = dict(theme="Ночная", wall="Север", glass="Жидкое стекло", engine="Яндекс")
        return {key: self.settings.value(key, value) for key, value in defaults.items()}

    def add_tab(self, home=True):
        view = QWebEngineView()
        page = QWebEnginePage(self.profile, view)
        view.setPage(page)
        page.newWindowRequested.connect(lambda request: request.openIn(self.add_tab(False).page()))
        self.tabs.setCurrentIndex(self.tabs.addTab(view, "Новая вкладка"))
        view.titleChanged.connect(lambda title: self.tab_title(view, title))
        view.urlChanged.connect(lambda: self.sync() if view is self.current() else None)
        view.loadFinished.connect(lambda ok: self.apply_home(view) if ok else None)
        if home:
            view.setUrl(HOME_PAGE)
        return view

    def apply_home(self, view):
        if view.url() == HOME_PAGE:
            prefs = json.dumps(dict(self.preferences(), clock=self.settings.value("clock", "Обычные"),
                                    revision=self.settings.value("clockRevision", 0, int)))
            view.page().runJavaScript(f"window.configure?.({prefs})")

    def tab_title(self, view, title):
        index = self.tabs.indexOf(view)
        if index >= 0:
            self.tabs.setTabText(index, title[:28] or "Новая вкладка")

    def sync(self):
        view = self.current()
        if view:
            self.address.setText("" if view.url() == HOME_PAGE else view.url().toDisplayString())

    def close_tab(self, index):
        view = self.tabs.widget(index)
        self.tabs.removeTab(index)
        view.deleteLater()
        if not self.tabs.count():
            self.add_tab()

    def download(self, item):
        path, _ = QFileDialog.getSaveFileName(self, "Сохранить файл", item.suggestedFileName())
        if path:
            item.setDownloadDirectory(str(Path(path).parent))
            item.setDownloadFileName(Path(path).name)
            item.accept()

    def customize(self):
        dialog = QDialog(self)
        dialog.setWindowTitle("Настройки · Кастомизация")
        layout = QFormLayout(dialog)
        layout.addRow("Кастомизация")
        for key, label, options in [
                ("theme", "Тема", ["Ночная", "Светлая"]),
                ("wall", "Обои", ["Север", "Дюны", "Лагуна"]),
                ("glass", "Поверхность", ["Жидкое стекло", "Матовое стекло"]),
                ("engine", "Поиск", list(ENGINES))]:
            combo = QComboBox()
            combo.addItems(options)
            combo.setCurrentText(self.preferences()[key])
            combo.currentTextChanged.connect(lambda value, k=key: self.change(k, value))
            layout.addRow(label, combo)
        layout.addRow("Часы", self.clock_control())
        dialog.exec()

    def clock_control(self):
        combo = QComboBox()
        combo.addItems(["Компактные", "Обычные", "Вытянутые"])
        combo.setCurrentText(self.settings.value("clock", "Обычные"))
        combo.currentTextChanged.connect(self.clock_preset)
        return combo

    def clock_preset(self, value):
        self.settings.setValue("clock", value)
        self.settings.setValue("clockRevision", self.settings.value("clockRevision", 0, int) + 1)
        self.change("clock", value)

    def change(self, key, value):
        self.settings.setValue(key, value)
        self.style()
        for index in range(self.tabs.count()):
            self.apply_home(self.tabs.widget(index))

    def style(self):
        dark = self.preferences()["theme"] == "Ночная"
        bg, panel, ink = ("#122520", "#244038", "#eef4dd") if dark else ("#e0e9dd", "#f7faf1", "#182d24")
        self.setStyleSheet(f"""
            QWidget {{background:{bg};color:{ink};font:14px sans-serif;}}
            QToolBar {{spacing:5px;padding:6px;border:0;}}
            QLineEdit,QComboBox,QTabBar::tab:selected {{background:{panel};border-radius:8px;padding:7px;}}
            QToolButton {{border:0;padding:7px;}} QToolButton:hover {{background:{panel};}}
            QTabBar::tab {{padding:8px 14px;}} QTabWidget::pane {{border:0;}}
        """)


if __name__ == "__main__":
    app = QApplication(sys.argv)
    app.setWindowIcon(QIcon(str(ASSETS / "icon.png")))
    window = Browser()
    window.setWindowTitle("Kivox")
    window.style()
    window.show()
    sys.exit(app.exec())
