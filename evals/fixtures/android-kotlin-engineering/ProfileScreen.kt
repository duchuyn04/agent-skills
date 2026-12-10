package com.example.app.profile

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun ProfileScreen(viewModel: ProfileViewModel, userId: String) {
    viewModel.load(userId)
    val state by viewModel.uiState.collectAsState()

    Column {
        Row {
            Text(text = "Profile")
            IconButton(
                onClick = { viewModel.load(userId) },
                modifier = Modifier.size(32.dp)
            ) {
                Icon(imageVector = Icons.Default.Refresh, contentDescription = null)
            }
        }
        when (val current = state) {
            is ProfileUiState.Loading -> Text("Loading...")
            is ProfileUiState.Ready -> Text(current.profile.displayName)
            is ProfileUiState.Error -> Text(current.message)
        }
    }
}
