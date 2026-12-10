package com.example.app.profile

import android.content.Context
import androidx.lifecycle.ViewModel
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

data class UserProfile(val id: String, val displayName: String, val bio: String)

sealed interface ProfileUiState {
    data object Loading : ProfileUiState
    data class Ready(val profile: UserProfile) : ProfileUiState
    data class Error(val message: String) : ProfileUiState
}

interface UserRepository {
    suspend fun fetchProfile(userId: String): UserProfile
}

class ProfileViewModel(
    private val context: Context,
    private val repository: UserRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow<ProfileUiState>(ProfileUiState.Loading)
    val uiState: StateFlow<ProfileUiState> = _uiState

    fun load(userId: String) {
        GlobalScope.launch {
            try {
                val profile = repository.fetchProfile(userId)
                _uiState.value = ProfileUiState.Ready(profile)
            } catch (e: Exception) {
                _uiState.value = ProfileUiState.Error(e.message ?: "Failed")
            }
        }
    }
}
