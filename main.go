package main

import (
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"

	_ "modernc.org/sqlite"
)

type Result struct {
	ID     int     `json:"id"`
	Sport  string  `json:"sport"`
	Metric string  `json:"metric"`
	Value  float64 `json:"value"`
	Date   string  `json:"date"`
}

var db *sql.DB

func main() {
	var err error
	db, err = sql.Open("sqlite", "./sport_tracker.db")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	createTable()

	http.HandleFunc("/api/results", handleResults)
	http.HandleFunc("/api/results/", handleResultByID)
	http.HandleFunc("/api/records", handleRecords)

	fs := http.FileServer(http.Dir("./static"))
	http.Handle("/", fs)

	log.Println("Сервер запущен на http://localhost:8080")
	log.Fatal(http.ListenAndServe(":8080", nil))
}

func createTable() {
	query := `
	CREATE TABLE IF NOT EXISTS results (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		sport TEXT NOT NULL,
		metric TEXT NOT NULL CHECK(metric IN ('distance', 'time', 'weight')),
		value REAL NOT NULL CHECK(value > 0),
		date TEXT NOT NULL
	);`
	if _, err := db.Exec(query); err != nil {
		log.Fatal(err)
	}
}

func validateResult(r Result) string {
	if strings.TrimSpace(r.Sport) == "" {
		return "Вид спорта обязателен для заполнения"
	}
	if r.Metric != "distance" && r.Metric != "time" && r.Metric != "weight" {
		return "Метрика должна быть: distance, time или weight"
	}
	if r.Value <= 0 {
		return "Значение результата должно быть больше 0"
	}
	if strings.TrimSpace(r.Date) == "" {
		return "Дата обязательна для заполнения"
	}
	return ""
}

func handleResults(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	switch r.Method {
	case http.MethodGet:
		sportFilter := r.URL.Query().Get("sport")
		sortBy := r.URL.Query().Get("sort")

		query := "SELECT id, sport, metric, value, date FROM results"
		var args []interface{}

		if sportFilter != "" {
			query += " WHERE LOWER(sport) = LOWER(?)"
			args = append(args, sportFilter)
		}

		switch sortBy {
		case "value_desc":
			query += " ORDER BY value DESC"
		case "value_asc":
			query += " ORDER BY value ASC"
		default:
			query += " ORDER BY date ASC, id ASC"
		}

		rows, err := db.Query(query, args...)
		if err != nil {
			http.Error(w, `{"error": "Ошибка получения данных"}`, http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		results := []Result{}
		for rows.Next() {
			var res Result
			if err := rows.Scan(&res.ID, &res.Sport, &res.Metric, &res.Value, &res.Date); err != nil {
				http.Error(w, `{"error": "Ошибка чтения строки БД"}`, http.StatusInternalServerError)
				return
			}
			results = append(results, res)
		}
		json.NewEncoder(w).Encode(results)

	case http.MethodPost:
		var res Result
		if err := json.NewDecoder(r.Body).Decode(&res); err != nil {
			http.Error(w, `{"error": "Неверный формат JSON"}`, http.StatusBadRequest)
			return
		}

		if errMsg := validateResult(res); errMsg != "" {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": errMsg})
			return
		}

		stmt, err := db.Prepare("INSERT INTO results(sport, metric, value, date) VALUES(?, ?, ?, ?)")
		if err != nil {
			http.Error(w, `{"error": "Ошибка подготовки запроса"}`, http.StatusInternalServerError)
			return
		}
		defer stmt.Close()

		dbRes, err := stmt.Exec(strings.TrimSpace(res.Sport), res.Metric, res.Value, res.Date)
		if err != nil {
			http.Error(w, `{"error": "Ошибка сохранения в БД"}`, http.StatusInternalServerError)
			return
		}

		id, _ := dbRes.LastInsertId()
		res.ID = int(id)
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(res)

	default:
		http.Error(w, `{"error": "Метод не поддерживается"}`, http.StatusMethodNotAllowed)
	}
}

func handleResultByID(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	idStr := strings.TrimPrefix(r.URL.Path, "/api/results/")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "Некорректный ID"})
		return
	}

	switch r.Method {
	case http.MethodPut:
		var res Result
		if err := json.NewDecoder(r.Body).Decode(&res); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "Неверный формат JSON"})
			return
		}

		if errMsg := validateResult(res); errMsg != "" {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": errMsg})
			return
		}

		dbRes, err := db.Exec(
			"UPDATE results SET sport = ?, metric = ?, value = ?, date = ? WHERE id = ?",
			strings.TrimSpace(res.Sport), res.Metric, res.Value, res.Date, id,
		)
		if err != nil {
			http.Error(w, `{"error": "Ошибка обновления"}`, http.StatusInternalServerError)
			return
		}

		rowsAffected, _ := dbRes.RowsAffected()
		if rowsAffected == 0 {
			w.WriteHeader(http.StatusNotFound)
			json.NewEncoder(w).Encode(map[string]string{"error": "Запись не найдена"})
			return
		}

		res.ID = id
		json.NewEncoder(w).Encode(res)

	case http.MethodDelete:
		dbRes, err := db.Exec("DELETE FROM results WHERE id = ?", id)
		if err != nil {
			http.Error(w, `{"error": "Ошибка удаления"}`, http.StatusInternalServerError)
			return
		}

		rowsAffected, _ := dbRes.RowsAffected()
		if rowsAffected == 0 {
			w.WriteHeader(http.StatusNotFound)
			json.NewEncoder(w).Encode(map[string]string{"error": "Запись не найдена"})
			return
		}

		w.WriteHeader(http.StatusNoContent)

	default:
		http.Error(w, `{"error": "Метод не поддерживается"}`, http.StatusMethodNotAllowed)
	}
}

func handleRecords(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if r.Method != http.MethodGet {
		http.Error(w, `{"error": "Метод не поддерживается"}`, http.StatusMethodNotAllowed)
		return
	}

	query := `
		SELECT id, sport, metric, 
		       CASE WHEN metric = 'time' THEN MIN(value) ELSE MAX(value) END as best_val,
		       date
		FROM results
		GROUP BY LOWER(sport), metric
		ORDER BY best_val DESC
	`
	rows, err := db.Query(query)
	if err != nil {
		http.Error(w, `{"error": "Ошибка расчета рекордов"}`, http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	records := []Result{}
	for rows.Next() {
		var res Result
		if err := rows.Scan(&res.ID, &res.Sport, &res.Metric, &res.Value, &res.Date); err == nil {
			records = append(records, res)
		}
	}
	json.NewEncoder(w).Encode(records)
}
